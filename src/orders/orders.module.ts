import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { MenuModule } from '../menu/menu.module';
import { PaymentsModule } from '../payments/payments.module';
import { GuestOrdersController } from './guest-orders.controller';
import { OrderPaymentsService } from './order-payments.service';
import { OrdersController } from './orders.controller';
import { OrdersGateway } from './orders.gateway';
import { OrdersService } from './orders.service';
import { RepeatOrderService } from './repeat-order.service';
import { TestPaymentsController } from './test-payments.controller';

@Module({
  imports: [MenuModule, AuthModule, PaymentsModule],
  controllers: [
    OrdersController,
    GuestOrdersController,
    TestPaymentsController,
  ],
  providers: [
    OrdersService,
    OrderPaymentsService,
    RepeatOrderService,
    OrdersGateway,
  ],
})
export class OrdersModule {}
