import type { PaymentMethod } from '../generated/prisma/client';

export type StartPaymentInput = {
  orderId: number;
  amount: number;
  method: PaymentMethod;
};

// Банк или агрегатор. Новый провайдер — ещё одна реализация и значение
// PAYMENT_PROVIDER; заказы о конкретном банке не знают.
export abstract class PaymentProvider {
  abstract readonly name: string;

  // Начать оплату: номер у провайдера и адрес, куда отправить гостя.
  abstract start(
    input: StartPaymentInput,
  ): Promise<{ externalId: string; redirectUrl: string }>;

  // Вернуть деньги. Может быть вызван повторно после сбоя — провайдер обязан
  // не вернуть их дважды (externalId — ключ идемпотентности).
  abstract refund(externalId: string, amount: number): Promise<void>;
}
