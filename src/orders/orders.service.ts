import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import type { AuthUser } from '../common/auth-user';
import type { OrderStatus } from '../generated/prisma/client';
import { MenuService } from '../menu/menu.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateOrderDto } from './dto/order-request.dto';
import { OrderDto, StaffOrderDto } from './dto/order-response.dto';
import { newTrackingToken, payUntil } from './order-payment';
import { OrderPaymentsService } from './order-payments.service';
import { ACTIVE_STATUSES, canTransition, statusLabels } from './order-status';
import { OrdersGateway } from './orders.gateway';
import { toOrderDto, toStaffOrderDto, withDetails } from './orders.mapper';

const MY_ORDERS_LIMIT = 20;
// Время получения: не раньше «сейчас» (с запасом на часы клиента) и не позже суток.
const PICKUP_PAST_TOLERANCE_MS = 5 * 60 * 1000;
const PICKUP_MAX_AHEAD_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly menuService: MenuService,
    private readonly gateway: OrdersGateway,
    private readonly paymentsService: OrderPaymentsService,
  ) {}

  // user — вошедший клиент; без него заказ гостевой. Персоналу заказ появится
  // только после оплаты (OrderPaymentsService.confirm).
  async create(
    user: AuthUser | undefined,
    dto: CreateOrderDto,
  ): Promise<OrderDto> {
    if (user && user.role !== 'client') {
      throw new ForbiddenException('Предзаказ оформляют клиенты');
    }
    const pickupAt = this.parsePickupAt(dto.pickupAt);
    // Цены, доступность и добавки — только из меню, а не из запроса.
    const lines = await this.menuService.resolveOrderLines(
      dto.items.map((line) => ({
        menuItemId: line.menuItemId,
        quantity: line.quantity,
        modifiers: (line.modifiers ?? []).map((modifier) => ({
          optionId: modifier.optionId,
          quantity: modifier.quantity ?? 1,
        })),
      })),
    );
    const total = lines.reduce(
      (sum, line) => sum + line.price * line.quantity,
      0,
    );
    // Гость видел другую сумму — цены изменились, пока корзина лежала.
    if (dto.expectedTotal !== undefined && dto.expectedTotal !== total) {
      throw new ConflictException(
        `Цены в меню изменились: сумма теперь ${formatTenge(total)} вместо ${formatTenge(dto.expectedTotal)}. Проверьте корзину`,
      );
    }

    // Заказ и его позиции создаются одной операцией (вложенный create атомарен).
    const order = await this.prisma.order.create({
      data: {
        userId: user?.id ?? null,
        phone: dto.phone,
        status: 'awaiting_payment',
        trackingToken: newTrackingToken(),
        total,
        comment: dto.comment ?? null,
        pickupAt,
        items: {
          create: lines.map(({ modifiers, ...line }) => ({
            ...line,
            modifiers: { create: modifiers },
          })),
        },
      },
      include: withDetails,
    });
    return toOrderDto(order);
  }

  async findMine(userId: number): Promise<OrderDto[]> {
    const orders = await this.prisma.order.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: MY_ORDERS_LIMIT,
      include: withDetails,
    });
    return orders.map(toOrderDto);
  }

  async findByToken(trackingToken: string): Promise<OrderDto> {
    const order = await this.prisma.order.findUnique({
      where: { trackingToken },
      include: withDetails,
    });
    if (!order) throw new NotFoundException('Заказ не найден');
    const deadline = payUntil(order);
    if (deadline && deadline.getTime() <= Date.now()) {
      // Гость смотрит на экран — не ждём минутной уборки.
      await this.paymentsService.cancelExpired(order.id);
      return this.findByToken(trackingToken);
    }
    return toOrderDto(order);
  }

  // Гость завёл аккаунт и сохраняет заказ в историю; чужой не отобрать.
  async claim(trackingToken: string, userId: number): Promise<OrderDto> {
    await this.prisma.order.updateMany({
      where: { trackingToken, userId: null },
      data: { userId },
    });
    const order = await this.prisma.order.findUnique({
      where: { trackingToken },
      include: withDetails,
    });
    if (!order) throw new NotFoundException('Заказ не найден');
    if (order.userId !== userId) {
      throw new ConflictException('Заказ уже сохранён в другом аккаунте');
    }
    return toOrderDto(order);
  }

  // Очередь персонала: активные заказы, старые сверху.
  async findQueue(): Promise<StaffOrderDto[]> {
    const orders = await this.prisma.order.findMany({
      where: { status: { in: ACTIVE_STATUSES } },
      orderBy: { createdAt: 'asc' },
      include: withDetails,
    });
    return orders.map(toStaffOrderDto);
  }

  // Гость назвал код: выдаём готовый заказ.
  async pickUp(code: string): Promise<StaffOrderDto> {
    const order = await this.prisma.order.findUnique({
      where: { pickupCode: code },
      select: { id: true, status: true },
    });
    if (!order) throw new NotFoundException('Заказа с таким кодом нет');
    if (order.status !== 'ready') {
      throw new ConflictException(
        `Заказ № ${order.id} ещё не готов: «${statusLabels[order.status]}»`,
      );
    }
    return this.changeStatus(order.id, 'completed');
  }

  async changeStatus(id: number, to: OrderStatus): Promise<StaffOrderDto> {
    const current = await this.prisma.order.findUnique({
      where: { id },
      select: { status: true },
    });
    if (!current) throw new NotFoundException('Заказ не найден');
    if (!canTransition(current.status, to)) {
      throw new ConflictException(
        `Нельзя перевести заказ из «${statusLabels[current.status]}» в «${statusLabels[to]}»`,
      );
    }

    // Условие на прежний статус: два бариста не переведут один заказ дважды.
    // Отмена оплаченного и отметка «вернуть деньги» — вместе или никак.
    const isFinal = to === 'completed' || to === 'cancelled';
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: { id, status: current.status },
        data: { status: to, ...(isFinal && { pickupCode: null }) },
      });
      if (count === 0) {
        throw new ConflictException('Заказ уже изменили — обновите очередь');
      }
      if (to === 'cancelled') {
        await tx.payment.updateMany({
          where: { orderId: id, status: 'paid' },
          data: { status: 'refund_pending' },
        });
      }
    });
    if (to === 'cancelled') await this.paymentsService.refundPending(id);

    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id },
      include: withDetails,
    });
    this.gateway.orderUpdated(toStaffOrderDto(order));
    this.gateway.orderUpdatedForClient(toOrderDto(order), order.userId);
    return toStaffOrderDto(order);
  }

  private parsePickupAt(value: string | null | undefined): Date | null {
    if (!value) return null;
    const pickupAt = new Date(value);
    const now = Date.now();
    if (
      pickupAt.getTime() < now - PICKUP_PAST_TOLERANCE_MS ||
      pickupAt.getTime() > now + PICKUP_MAX_AHEAD_MS
    ) {
      throw new BadRequestException(
        'Время получения — от текущего момента до суток вперёд',
      );
    }
    return pickupAt;
  }
}

function formatTenge(value: number): string {
  return `${value.toLocaleString('ru-RU')} ₸`;
}
