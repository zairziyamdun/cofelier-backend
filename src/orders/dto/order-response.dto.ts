import { ApiProperty } from '@nestjs/swagger';

import { OrderStatus } from '../../generated/prisma/enums';
import { ORDER_PAYMENT_STATES, type OrderPaymentState } from '../order-payment';

export class OrderItemModifierDto {
  @ApiProperty({ example: 'Молоко' })
  groupName!: string;

  @ApiProperty({ example: 'Овсяное' })
  optionName!: string;

  @ApiProperty({
    example: 300,
    description: 'Надбавка за штуку на момент заказа',
  })
  priceDelta!: number;

  @ApiProperty({ example: 1 })
  quantity!: number;

  @ApiProperty({
    description: 'Был вариантом по умолчанию — бариста выделяет только отличия',
  })
  isDefault!: boolean;
}

export class OrderItemDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: 3 })
  menuItemId!: number;

  @ApiProperty({
    example: 'Капучино',
    description: 'Название на момент заказа',
  })
  name!: string;

  @ApiProperty({
    example: 1800,
    description: 'Цена за штуку вместе с добавками, на момент заказа',
  })
  price!: number;

  @ApiProperty({ example: 2 })
  quantity!: number;

  @ApiProperty({ type: [OrderItemModifierDto] })
  modifiers!: OrderItemModifierDto[];
}

export class OrderBaseDto {
  @ApiProperty({ example: 12 })
  id!: number;

  @ApiProperty({ enum: OrderStatus, enumName: 'OrderStatus' })
  status!: OrderStatus;

  @ApiProperty({ example: 3000, description: 'Сумма в целых тенге' })
  total!: number;

  @ApiProperty({ type: String, nullable: true })
  comment!: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'null — как можно скорее',
  })
  pickupAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;

  @ApiProperty({
    enum: ORDER_PAYMENT_STATES,
    enumName: 'OrderPaymentState',
    nullable: true,
    description: 'null — старый заказ с оплатой при получении',
  })
  paymentStatus!: OrderPaymentState | null;

  @ApiProperty({ type: [OrderItemDto] })
  items!: OrderItemDto[];
}

// Заказ для его владельца: гостя со ссылкой или вошедшего клиента.
export class OrderDto extends OrderBaseDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Секрет ссылки /order/<token>',
  })
  trackingToken!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '4827',
    description: 'Код выдачи: есть с оплаты до выдачи',
  })
  pickupCode!: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'До какого момента можно оплатить; null — уже не нужно',
  })
  payUntil!: string | null;

  @ApiProperty({ description: 'Последняя попытка оплаты не прошла' })
  lastPaymentFailed!: boolean;

  @ApiProperty({ description: 'Сохранён в аккаунте клиента' })
  inAccount!: boolean;
}

export class RepeatModifierDto {
  @ApiProperty({ example: 21 })
  optionId!: number;

  @ApiProperty({ example: 1 })
  quantity!: number;
}

export class RepeatLineDto {
  @ApiProperty({ example: 3 })
  menuItemId!: number;

  @ApiProperty({
    example: 'Капучино',
    description: 'Название на момент заказа',
  })
  name!: string;

  @ApiProperty({ example: 2 })
  quantity!: number;

  @ApiProperty({ type: [RepeatModifierDto] })
  modifiers!: RepeatModifierDto[];

  @ApiProperty({
    description:
      'false — так по меню больше не собрать (нет позиции, добавка закончилась…)',
  })
  available!: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Почему нельзя повторить — для гостя',
  })
  reason!: string | null;
}

// Последний заказ гостя, разобранный по текущему меню: что можно положить в
// корзину как есть, а что — нет. Цены считает сайт по свежему меню.
export class RepeatOrderDto {
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'null — заказов ещё не было',
  })
  orderId!: number | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  createdAt!: string | null;

  @ApiProperty({ type: [RepeatLineDto] })
  lines!: RepeatLineDto[];
}

// Заказ для персонала: кто забирает и как с ним связаться.
export class StaffOrderDto extends OrderBaseDto {
  @ApiProperty({ example: 'Анна', description: 'Без аккаунта — «Гость»' })
  customerName!: string;

  @ApiProperty({ type: String, nullable: true, example: '+77001234567' })
  customerPhone!: string | null;

  @ApiProperty({ description: 'Выдаётся по коду, который назовёт гость' })
  needsPickupCode!: boolean;
}
