import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';

import { PaymentProvider } from './payment-provider';

// Без настоящих денег: гость попадает на страницу сайта «Тестовая оплата».
@Injectable()
export class TestPaymentProvider extends PaymentProvider {
  readonly name = 'test';

  start(): Promise<{ externalId: string; redirectUrl: string }> {
    const externalId = randomUUID();
    return Promise.resolve({
      externalId,
      redirectUrl: `/pay/test/${externalId}`,
    });
  }

  refund(): Promise<void> {
    return Promise.resolve();
  }
}
