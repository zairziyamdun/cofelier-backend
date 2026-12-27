import type {
  Order,
  OrderItem,
  OrderItemModifier,
  Payment,
  Prisma,
  User,
} from '../generated/prisma/client';
import {
  OrderBaseDto,
  OrderDto,
  OrderItemDto,
  StaffOrderDto,
} from './dto/order-response.dto';
import { orderPaymentState, payUntil } from './order-payment';

export const withDetails = {
  items: {
    orderBy: { id: 'asc' as const },
    include: { modifiers: { orderBy: { id: 'asc' as const } } },
  },
  payments: { orderBy: { id: 'asc' as const } },
  user: { select: { name: true } },
} satisfies Prisma.OrderInclude;

export type OrderWithDetails = Order & {
  items: (OrderItem & { modifiers: OrderItemModifier[] })[];
  payments: Payment[];
  user: Pick<User, 'name'> | null;
};

function toOrderItemDto(
  item: OrderItem & { modifiers: OrderItemModifier[] },
): OrderItemDto {
  return {
    id: item.id,
    menuItemId: item.menuItemId,
    name: item.name,
    price: item.price,
    quantity: item.quantity,
    modifiers: item.modifiers.map((modifier) => ({
      groupName: modifier.groupName,
      optionName: modifier.optionName,
      priceDelta: modifier.priceDelta,
      quantity: modifier.quantity,
      isDefault: modifier.isDefault,
    })),
  };
}

function toOrderBaseDto(order: OrderWithDetails): OrderBaseDto {
  return {
    id: order.id,
    status: order.status,
    total: order.total,
    comment: order.comment,
    pickupAt: order.pickupAt?.toISOString() ?? null,
    createdAt: order.createdAt.toISOString(),
    // Без ссылки — заказ до появления оплаты на сайте: платят при получении.
    paymentStatus: order.trackingToken
      ? orderPaymentState(order.payments)
      : null,
    items: order.items.map(toOrderItemDto),
  };
}

// Для владельца: с кодом выдачи и секретом ссылки.
export function toOrderDto(order: OrderWithDetails): OrderDto {
  return {
    ...toOrderBaseDto(order),
    trackingToken: order.trackingToken,
    pickupCode: order.pickupCode,
    payUntil: payUntil(order)?.toISOString() ?? null,
    lastPaymentFailed: order.payments.at(-1)?.status === 'failed',
    inAccount: order.userId !== null,
  };
}

// Персоналу код не отдаётся: его называет гость, иначе сверять нечего.
export function toStaffOrderDto(order: OrderWithDetails): StaffOrderDto {
  return {
    ...toOrderBaseDto(order),
    customerName: order.user?.name ?? 'Гость',
    customerPhone: order.phone,
    needsPickupCode: order.pickupCode !== null,
  };
}
