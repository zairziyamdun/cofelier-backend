import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';

import { isUniqueViolation } from '../common/prisma-errors';
import type { PaymentMethod } from '../generated/prisma/client';
import { PaymentProvider } from '../payments/payment-provider';
import { PrismaService } from '../prisma/prisma.service';
import { TestPaymentDto } from './dto/payment.dto';
import { newPickupCode, PAYMENT_WINDOW_MS, payUntil } from './order-payment';
import { OrdersGateway } from './orders.gateway';
import { toOrderDto, toStaffOrderDto, withDetails } from './orders.mapper';

const SWEEP_INTERVAL_MS = 60 * 1000;
const PICKUP_CODE_ATTEMPTS = 10;

// Деньги заказа: начать оплату, принять подтверждение, вернуть, отменить
// неоплаченный. Оплаченным заказ делает только ответ провайдера.
@Injectable()
export class OrderPaymentsService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(OrderPaymentsService.name);
  private sweepTimer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: PaymentProvider,
    private readonly gateway: OrdersGateway,
  ) {}

  onApplicationBootstrap(): void {
    this.sweepTimer = setInterval(() => void this.sweep(), SWEEP_INTERVAL_MS);
    this.sweepTimer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.sweepTimer);
  }

  async start(trackingToken: string, method: PaymentMethod): Promise<string> {
    const order = await this.prisma.order.findUnique({
      where: { trackingToken },
    });
    if (!order) throw new NotFoundException('Заказ не найден');
    const deadline = payUntil(order);
    if (!deadline) {
      throw new ConflictException('Этот заказ уже оплачен или отменён');
    }
    if (deadline.getTime() <= Date.now()) {
      throw new ConflictException(
        'Время на оплату вышло — оформите заказ заново',
      );
    }

    const { externalId, redirectUrl } = await this.provider.start({
      orderId: order.id,
      amount: order.total,
      method,
    });
    await this.prisma.payment.create({
      data: {
        orderId: order.id,
        provider: this.provider.name,
        externalId,
        method,
        amount: order.total,
      },
    });
    return redirectUrl;
  }

  // Провайдер подтвердил оплату. Повторное подтверждение ничего не меняет.
  async confirm(externalId: string): Promise<void> {
    const payment = await this.findPayment(externalId);
    const outcome = await this.applyPaid(payment.id, payment.orderId);
    if (outcome === 'paid') {
      const order = await this.prisma.order.findUniqueOrThrow({
        where: { id: payment.orderId },
        include: withDetails,
      });
      // Бариста узнаёт о заказе только сейчас — после оплаты.
      this.gateway.orderCreated(toStaffOrderDto(order));
      this.gateway.orderUpdatedForClient(toOrderDto(order), order.userId);
    }
    if (outcome === 'refund') await this.refundPending(payment.orderId);
  }

  async decline(externalId: string): Promise<void> {
    const payment = await this.findPayment(externalId);
    await this.prisma.payment.updateMany({
      where: { id: payment.id, status: 'pending' },
      data: { status: 'failed' },
    });
  }

  async testPayment(externalId: string): Promise<TestPaymentDto> {
    const payment = await this.findPayment(externalId);
    return {
      orderId: payment.orderId,
      amount: payment.amount,
      method: payment.method,
      status: payment.status,
      trackingToken: payment.order.trackingToken,
    };
  }

  // Возврат уже отмеченных refund_pending. Сбой провайдера заказ не ломает:
  // отметка остаётся, и возврат повторит sweep.
  async refundPending(orderId?: number): Promise<void> {
    const payments = await this.prisma.payment.findMany({
      where: { status: 'refund_pending', orderId },
    });
    for (const payment of payments) {
      try {
        await this.provider.refund(payment.externalId, payment.amount);
        await this.prisma.payment.updateMany({
          where: { id: payment.id, status: 'refund_pending' },
          data: { status: 'refunded' },
        });
      } catch (error) {
        this.logger.error(
          `Возврат оплаты ${payment.id} не прошёл`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }
  }

  // Не оплатили вовремя — отменяем: корзина гостя цела, код не выдан.
  async cancelExpired(orderId?: number): Promise<void> {
    const overdue = await this.prisma.order.findMany({
      where: {
        id: orderId,
        status: 'awaiting_payment',
        createdAt: { lte: new Date(Date.now() - PAYMENT_WINDOW_MS) },
      },
      include: withDetails,
    });
    for (const order of overdue) {
      const { count } = await this.prisma.order.updateMany({
        where: { id: order.id, status: 'awaiting_payment' },
        data: { status: 'cancelled' },
      });
      if (count === 0) continue;
      this.gateway.orderUpdatedForClient(
        toOrderDto({ ...order, status: 'cancelled' }),
        order.userId,
      );
    }
  }

  private async sweep(): Promise<void> {
    try {
      await this.cancelExpired();
      await this.refundPending();
    } catch (error) {
      this.logger.error(error, 'payments sweep failed');
    }
  }

  private async findPayment(externalId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { externalId },
      include: { order: { select: { trackingToken: true } } },
    });
    if (!payment) throw new NotFoundException('Оплата не найдена');
    return payment;
  }

  // Код занят другим действующим заказом — повторяем всю транзакцию с новым.
  private async applyPaid(
    paymentId: number,
    orderId: number,
  ): Promise<'paid' | 'refund' | 'ignored'> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const { count } = await tx.payment.updateMany({
            where: { id: paymentId, status: { in: ['pending', 'failed'] } },
            data: { status: 'paid' },
          });
          if (count === 0) return 'ignored';

          const updated = await tx.order.updateMany({
            where: { id: orderId, status: 'awaiting_payment' },
            data: { status: 'new', pickupCode: newPickupCode() },
          });
          if (updated.count > 0) return 'paid';

          // Заказ уже отменён по времени или оплачен другой попыткой — деньги
          // пришли зря, возвращаем.
          await tx.payment.update({
            where: { id: paymentId },
            data: { status: 'refund_pending' },
          });
          return 'refund';
        });
      } catch (error) {
        if (!isUniqueViolation(error) || attempt >= PICKUP_CODE_ATTEMPTS) {
          throw error;
        }
      }
    }
  }
}
