import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import type { MenuItem, User } from '../src/generated/prisma/client';
import type {
  OrderDto,
  RepeatOrderDto,
  StaffOrderDto,
} from '../src/orders/dto/order-response.dto';
import { PAYMENT_WINDOW_MS } from '../src/orders/order-payment';
import { OrderPaymentsService } from '../src/orders/order-payments.service';
import { PaymentProvider } from '../src/payments/payment-provider';
import { PrismaService } from '../src/prisma/prisma.service';
import { payOrder, startPayment, TEST_PHONE } from './helpers/payments';
import { testUsers } from './helpers/users';

describe('Заказ без регистрации и оплата (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const users = testUsers(() => app, 'guest-orders');
  let client: User;
  let otherClient: User;
  let barista: User;
  let latte: MenuItem;

  const api = () => request(app.getHttpServer());

  async function guestOrder(): Promise<OrderDto> {
    const response = await api()
      .post('/api/orders')
      .send({
        phone: TEST_PHONE,
        items: [{ menuItemId: latte.id, quantity: 2 }],
      })
      .expect(201);
    return response.body as OrderDto;
  }

  async function track(order: OrderDto): Promise<OrderDto> {
    const response = await api()
      .get(`/api/orders/track/${order.trackingToken}`)
      .expect(200);
    return response.body as OrderDto;
  }

  async function queue(): Promise<StaffOrderDto[]> {
    const response = await api()
      .get('/api/orders/queue')
      .set('Cookie', users.cookie(barista))
      .expect(200);
    return response.body as StaffOrderDto[];
  }

  const setStatus = (id: number, status: string) =>
    api()
      .patch(`/api/orders/${id}/status`)
      .set('Cookie', users.cookie(barista))
      .send({ status });

  const pickUp = (user: User, code: string | null) =>
    api()
      .post('/api/orders/pickup')
      .set('Cookie', users.cookie(user))
      .send({ code });

  const confirm = (paymentId: string) =>
    api().post(`/api/payments/test/${paymentId}/confirm`);

  const makeOverdue = (order: OrderDto) =>
    prisma.order.update({
      where: { id: order.id },
      data: { createdAt: new Date(Date.now() - PAYMENT_WINDOW_MS - 1000) },
    });

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    client = await users.create('client');
    otherClient = await users.create('client');
    barista = await users.create('barista');
    const category = await prisma.menuCategory.findFirstOrThrow({
      orderBy: { id: 'asc' },
    });
    latte = await prisma.menuItem.create({
      data: {
        categoryId: category.id,
        slug: `guest-latte-${Date.now()}`,
        name: 'Латте гостя',
        price: 1600,
      },
    });
  });

  afterAll(async () => {
    await prisma.order.deleteMany({
      where: { items: { some: { menuItemId: latte.id } } },
    });
    await prisma.menuItem.delete({ where: { id: latte.id } });
    await users.cleanup();
    await app.close();
  });

  it('гость оформляет, платит, получает код, бариста выдаёт по коду', async () => {
    const created = await guestOrder();
    expect(created).toMatchObject({
      status: 'awaiting_payment',
      paymentStatus: 'unpaid',
      pickupCode: null,
      inAccount: false,
      total: 3200,
    });
    expect(created.payUntil).not.toBeNull();
    expect((await queue()).some((item) => item.id === created.id)).toBe(false);
    await setStatus(created.id, 'accepted').expect(409);

    const paid = await payOrder(app, created);
    expect(paid).toMatchObject({ status: 'new', paymentStatus: 'paid' });
    expect(paid.pickupCode).toMatch(/^\d{4}$/);

    const inQueue = (await queue()).find((item) => item.id === created.id);
    expect(inQueue).toMatchObject({
      customerName: 'Гость',
      customerPhone: '+77001234567',
      needsPickupCode: true,
      paymentStatus: 'paid',
    });
    // Код и секрет ссылки персоналу не видны: код называет гость.
    expect(inQueue).not.toHaveProperty('pickupCode');
    expect(inQueue).not.toHaveProperty('trackingToken');

    const early = await pickUp(barista, paid.pickupCode).expect(409);
    expect((early.body as { message: string }).message).toContain('не готов');
    for (const status of ['accepted', 'preparing', 'ready']) {
      await setStatus(created.id, status).expect(200);
    }
    await pickUp(barista, paid.pickupCode).expect(200);
    expect(await track(created)).toMatchObject({
      status: 'completed',
      pickupCode: null,
    });
    await pickUp(barista, paid.pickupCode).expect(404);
  });

  it('выдача по коду — только персоналу', async () => {
    await pickUp(client, '1234').expect(403);
    await api().post('/api/orders/pickup').send({ code: '1234' }).expect(401);
    await pickUp(barista, '12').expect(400);
  });

  it('телефон обязателен и проверяется', async () => {
    const items = [{ menuItemId: latte.id, quantity: 1 }];
    await api().post('/api/orders').send({ items }).expect(400);
    const response = await api()
      .post('/api/orders')
      .send({ items, phone: '12345' })
      .expect(400);
    expect(JSON.stringify(response.body)).toContain('номер телефона');
  });

  it('с просроченным входом заказ оформляется как гостевой', async () => {
    const response = await api()
      .post('/api/orders')
      .set('Cookie', 'access_token=expired')
      .send({
        phone: TEST_PHONE,
        items: [{ menuItemId: latte.id, quantity: 1 }],
      })
      .expect(201);
    expect((response.body as OrderDto).inAccount).toBe(false);
  });

  it('чужая ссылка — 404', async () => {
    await api().get('/api/orders/track/unknown').expect(404);
    await api().get('/api/orders/track/unknown/repeat').expect(404);
    await api()
      .post('/api/orders/track/unknown/pay')
      .send({ method: 'kaspi' })
      .expect(404);
    await confirm('unknown').expect(404);
  });

  it('отказ от оплаты — можно выбрать другой банк', async () => {
    const created = await guestOrder();
    const first = await startPayment(app, created);
    await api().post(`/api/payments/test/${first}/decline`).expect(200);
    expect(await track(created)).toMatchObject({
      status: 'awaiting_payment',
      lastPaymentFailed: true,
    });
    expect(await payOrder(app, created)).toMatchObject({
      status: 'new',
      paymentStatus: 'paid',
      lastPaymentFailed: false,
    });
  });

  it('повторное подтверждение ничего не меняет, вторая оплата возвращается', async () => {
    const created = await guestOrder();
    const first = await startPayment(app, created);
    const second = await startPayment(app, created);
    await confirm(first).expect(200);
    const { pickupCode } = await track(created);
    await confirm(first).expect(200);
    const extra = await confirm(second).expect(200);
    expect(extra.body).toMatchObject({ status: 'refunded' });
    expect(await track(created)).toMatchObject({
      pickupCode,
      paymentStatus: 'paid',
    });
    await api()
      .post(`/api/orders/track/${created.trackingToken}/pay`)
      .send({ method: 'card' })
      .expect(409);
  });

  it('не оплатили вовремя — отменён, поздние деньги возвращаются', async () => {
    const created = await guestOrder();
    const payment = await startPayment(app, created);
    await makeOverdue(created);
    await api()
      .post(`/api/orders/track/${created.trackingToken}/pay`)
      .send({ method: 'card' })
      .expect(409);
    expect((await track(created)).status).toBe('cancelled');

    const late = await confirm(payment).expect(200);
    expect(late.body).toMatchObject({ status: 'refunded' });
    expect(await track(created)).toMatchObject({
      status: 'cancelled',
      paymentStatus: 'refunded',
      pickupCode: null,
    });
  });

  it('отмена оплаченного возвращает деньги, сбой возврата повторяется', async () => {
    const created = await payOrder(app, await guestOrder());
    const refund = jest
      .spyOn(app.get(PaymentProvider), 'refund')
      .mockRejectedValueOnce(new Error('банк недоступен'));
    await setStatus(created.id, 'cancelled').expect(200);
    expect(await track(created)).toMatchObject({
      status: 'cancelled',
      paymentStatus: 'refunding',
      pickupCode: null,
    });
    await app.get(OrderPaymentsService).refundPending(created.id);
    expect((await track(created)).paymentStatus).toBe('refunded');
    expect(refund).toHaveBeenCalledTimes(2);
    refund.mockRestore();
  });

  it('гость повторяет заказ и сохраняет его в аккаунт', async () => {
    const created = await guestOrder();
    const path = `/api/orders/track/${created.trackingToken}`;
    const repeat = await api().get(`${path}/repeat`).expect(200);
    expect((repeat.body as RepeatOrderDto).lines[0]).toMatchObject({
      menuItemId: latte.id,
      quantity: 2,
      available: true,
    });

    const claim = (user?: User) => {
      const call = api().post(`${path}/claim`);
      return user ? call.set('Cookie', users.cookie(user)) : call;
    };
    await claim().expect(401);
    await claim(barista).expect(403);
    const saved = await claim(client).expect(200);
    expect((saved.body as OrderDto).inAccount).toBe(true);
    await claim(otherClient).expect(409);

    const mine = await api()
      .get('/api/orders/my')
      .set('Cookie', users.cookie(client))
      .expect(200);
    expect((mine.body as OrderDto[]).map((item) => item.id)).toContain(
      created.id,
    );
  });
});
