import { randomBytes, randomInt } from 'node:crypto';

import type { OrderStatus, PaymentStatus } from '../generated/prisma/client';

export const PAYMENT_WINDOW_MS = 15 * 60 * 1000;

// Что с деньгами за заказ в целом — по всем попыткам оплаты.
export const ORDER_PAYMENT_STATES = [
  'unpaid',
  'paid',
  'refunding',
  'refunded',
] as const;
export type OrderPaymentState = (typeof ORDER_PAYMENT_STATES)[number];

export function orderPaymentState(
  payments: { status: PaymentStatus }[],
): OrderPaymentState {
  const has = (status: PaymentStatus) =>
    payments.some((payment) => payment.status === status);
  if (has('paid')) return 'paid';
  if (has('refund_pending')) return 'refunding';
  if (has('refunded')) return 'refunded';
  return 'unpaid';
}

// До какого момента можно оплатить; null — оплата уже не нужна.
export function payUntil(order: {
  status: OrderStatus;
  createdAt: Date;
}): Date | null {
  if (order.status !== 'awaiting_payment') return null;
  return new Date(order.createdAt.getTime() + PAYMENT_WINDOW_MS);
}

// Секрет ссылки на заказ: 192 бита, подобрать нельзя.
export function newTrackingToken(): string {
  return randomBytes(24).toString('base64url');
}

// Код называют вслух у стойки: четыре цифры без нуля в начале.
export function newPickupCode(): string {
  return String(randomInt(1000, 10_000));
}
