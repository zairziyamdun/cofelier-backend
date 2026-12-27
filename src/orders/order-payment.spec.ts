import {
  newPickupCode,
  newTrackingToken,
  orderPaymentState,
  PAYMENT_WINDOW_MS,
  payUntil,
} from './order-payment';

describe('оплата заказа', () => {
  it('состояние — по всем попыткам', () => {
    expect(orderPaymentState([])).toBe('unpaid');
    expect(
      orderPaymentState([{ status: 'failed' }, { status: 'pending' }]),
    ).toBe('unpaid');
    expect(orderPaymentState([{ status: 'failed' }, { status: 'paid' }])).toBe(
      'paid',
    );
    expect(orderPaymentState([{ status: 'refund_pending' }])).toBe('refunding');
    expect(orderPaymentState([{ status: 'refunded' }])).toBe('refunded');
  });

  it('лишняя оплата возвращается, но заказ остаётся оплаченным', () => {
    expect(
      orderPaymentState([{ status: 'paid' }, { status: 'refunded' }]),
    ).toBe('paid');
  });

  it('срок оплаты есть только у неоплаченного заказа', () => {
    const createdAt = new Date('2026-12-27T10:00:00Z');
    expect(payUntil({ status: 'awaiting_payment', createdAt })).toEqual(
      new Date(createdAt.getTime() + PAYMENT_WINDOW_MS),
    );
    expect(payUntil({ status: 'new', createdAt })).toBeNull();
  });

  it('код — четыре цифры, секрет ссылки — длинный и разный', () => {
    expect(newPickupCode()).toMatch(/^[1-9]\d{3}$/);
    expect(newTrackingToken()).toHaveLength(32);
    expect(newTrackingToken()).not.toBe(newTrackingToken());
  });
});
