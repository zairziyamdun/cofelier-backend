import { HttpException, Injectable, NotFoundException } from '@nestjs/common';

import type { Prisma } from '../generated/prisma/client';
import { MenuService } from '../menu/menu.service';
import { PrismaService } from '../prisma/prisma.service';
import { RepeatLineDto, RepeatOrderDto } from './dto/order-response.dto';

const withItems = {
  items: {
    orderBy: { id: 'asc' as const },
    include: { modifiers: { orderBy: { id: 'asc' as const } } },
  },
} satisfies Prisma.OrderInclude;
type OrderToRepeat = Prisma.OrderGetPayload<{ include: typeof withItems }>;

// «Повторить»: каждая строка прошлого заказа проверена по текущему меню
// отдельно — одна закончившаяся позиция не мешает остальным.
@Injectable()
export class RepeatOrderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly menuService: MenuService,
  ) {}

  // Последний состоявшийся заказ клиента: не отменённый и оплаченный.
  async lastOf(userId: number): Promise<RepeatOrderDto> {
    const order = await this.prisma.order.findFirst({
      where: { userId, status: { notIn: ['cancelled', 'awaiting_payment'] } },
      orderBy: { createdAt: 'desc' },
      include: withItems,
    });
    if (!order) return { orderId: null, createdAt: null, lines: [] };
    return this.toRepeat(order);
  }

  async byToken(trackingToken: string): Promise<RepeatOrderDto> {
    const order = await this.prisma.order.findUnique({
      where: { trackingToken },
      include: withItems,
    });
    if (!order) throw new NotFoundException('Заказ не найден');
    return this.toRepeat(order);
  }

  private async toRepeat(order: OrderToRepeat): Promise<RepeatOrderDto> {
    const lines: RepeatLineDto[] = [];
    for (const item of order.items) {
      const base = {
        menuItemId: item.menuItemId,
        name: item.name,
        quantity: item.quantity,
      };
      // Вариант удалили из меню — копия названия есть, а собрать заново нечем.
      if (item.modifiers.some((modifier) => modifier.optionId === null)) {
        lines.push({
          ...base,
          modifiers: [],
          available: false,
          reason: 'Добавки к этой позиции изменились',
        });
        continue;
      }
      const modifiers = item.modifiers.map((modifier) => ({
        optionId: modifier.optionId ?? 0,
        quantity: modifier.quantity,
      }));
      lines.push({
        ...base,
        modifiers,
        ...(await this.checkLine(item.menuItemId, item.quantity, modifiers)),
      });
    }
    return {
      orderId: order.id,
      createdAt: order.createdAt.toISOString(),
      lines,
    };
  }

  private async checkLine(
    menuItemId: number,
    quantity: number,
    modifiers: { optionId: number; quantity: number }[],
  ): Promise<{ available: boolean; reason: string | null }> {
    try {
      await this.menuService.resolveOrderLines([
        { menuItemId, quantity, modifiers },
      ]);
      return { available: true, reason: null };
    } catch (error) {
      if (error instanceof HttpException) {
        return { available: false, reason: repeatReason(error.message) };
      }
      throw error;
    }
  }
}

// Тексты проверки написаны для оформления («— уберите из корзины»); для
// «Повторить» корзины ещё нет — хвост с советом убираем.
function repeatReason(message: string): string {
  return message.replace(/ — (уберите из корзины|обновите корзину)$/, '');
}
