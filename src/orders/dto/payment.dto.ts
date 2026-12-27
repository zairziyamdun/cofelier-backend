import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, Matches } from 'class-validator';

import { Trim } from '../../common/transforms';
import { PaymentMethod, PaymentStatus } from '../../generated/prisma/enums';

export class StartPaymentDto {
  @ApiProperty({ enum: PaymentMethod, enumName: 'PaymentMethod' })
  @IsEnum(PaymentMethod, { message: 'Выберите способ оплаты' })
  method!: PaymentMethod;
}

export class PaymentRedirectDto {
  @ApiProperty({
    description: 'Куда отправить гостя: страница банка или путь на сайте',
    example: '/pay/test/6f1c…',
  })
  redirectUrl!: string;
}

export class PickupDto {
  @ApiProperty({ example: '4827', description: 'Код, который назвал гость' })
  @Trim()
  @Matches(/^\d{4}$/, { message: 'Код — четыре цифры' })
  code!: string;
}

// Страница «Тестовая оплата»: что оплачивают и куда вернуться.
export class TestPaymentDto {
  @ApiProperty({ example: 12 })
  orderId!: number;

  @ApiProperty({ example: 3000, description: 'Сумма в целых тенге' })
  amount!: number;

  @ApiProperty({ enum: PaymentMethod, enumName: 'PaymentMethod' })
  method!: PaymentMethod;

  @ApiProperty({ enum: PaymentStatus, enumName: 'PaymentStatus' })
  status!: PaymentStatus;

  @ApiProperty({ type: String, nullable: true })
  trackingToken!: string | null;
}
