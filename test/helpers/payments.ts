import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';

import type { OrderDto } from '../../src/orders/dto/order-response.dto';
import type { PaymentRedirectDto } from '../../src/orders/dto/payment.dto';

export const TEST_PHONE = '+7 700 123 45 67';

// Начать тестовую оплату; возвращает её номер у «банка».
export async function startPayment(
  app: INestApplication<App>,
  order: OrderDto,
): Promise<string> {
  const response = await request(app.getHttpServer())
    .post(`/api/orders/track/${order.trackingToken}/pay`)
    .send({ method: 'kaspi' })
    .expect(200);
  const { redirectUrl } = response.body as PaymentRedirectDto;
  return redirectUrl.replace('/pay/test/', '');
}

// Полный путь гостя: оплатить заказ и получить его с кодом.
export async function payOrder(
  app: INestApplication<App>,
  order: OrderDto,
): Promise<OrderDto> {
  const paymentId = await startPayment(app, order);
  await request(app.getHttpServer())
    .post(`/api/payments/test/${paymentId}/confirm`)
    .expect(200);
  const response = await request(app.getHttpServer())
    .get(`/api/orders/track/${order.trackingToken}`)
    .expect(200);
  return response.body as OrderDto;
}
