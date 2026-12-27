import { Module } from '@nestjs/common';

import { PaymentProvider } from './payment-provider';
import { TestPaymentProvider } from './test-payment-provider';

@Module({
  // Единственный провайдер — тестовый; настоящий выбирается по PAYMENT_PROVIDER.
  providers: [{ provide: PaymentProvider, useClass: TestPaymentProvider }],
  exports: [PaymentProvider],
})
export class PaymentsModule {}
