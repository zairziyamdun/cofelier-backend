import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCookieAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

import type { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { OrderDto, RepeatOrderDto } from './dto/order-response.dto';
import { PaymentRedirectDto, StartPaymentDto } from './dto/payment.dto';
import { ORDER_THROTTLE } from './order-throttle';
import { OrderPaymentsService } from './order-payments.service';
import { OrdersService } from './orders.service';
import { RepeatOrderService } from './repeat-order.service';

// Заказ по секрету ссылки: кто знает токен, тот и гость этого заказа.
@ApiTags('orders')
@ApiNotFoundResponse({ description: 'Заказ не найден' })
@Controller('orders/track/:token')
export class GuestOrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly paymentsService: OrderPaymentsService,
    private readonly repeatService: RepeatOrderService,
  ) {}

  @Get()
  @Public()
  @ApiOperation({ summary: 'Заказ по ссылке: статус и код выдачи' })
  @ApiOkResponse({ type: OrderDto })
  track(@Param('token') token: string): Promise<OrderDto> {
    return this.ordersService.findByToken(token);
  }

  @Get('repeat')
  @Public()
  @ApiOperation({ summary: 'Строки заказа для «Повторить» без входа' })
  @ApiOkResponse({ type: RepeatOrderDto })
  repeat(@Param('token') token: string): Promise<RepeatOrderDto> {
    return this.repeatService.byToken(token);
  }

  @Post('pay')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle(ORDER_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Начать оплату выбранным способом' })
  @ApiOkResponse({ type: PaymentRedirectDto })
  @ApiConflictResponse({ description: 'Уже оплачен, отменён или вышло время' })
  @ApiTooManyRequestsResponse({ description: 'Слишком много попыток' })
  async pay(
    @Param('token') token: string,
    @Body() dto: StartPaymentDto,
  ): Promise<PaymentRedirectDto> {
    return { redirectUrl: await this.paymentsService.start(token, dto.method) };
  }

  @Post('claim')
  @Roles('client')
  @ApiCookieAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Сохранить гостевой заказ в свой аккаунт' })
  @ApiOkResponse({ type: OrderDto })
  @ApiConflictResponse({ description: 'Заказ уже в другом аккаунте' })
  claim(
    @CurrentUser() user: AuthUser,
    @Param('token') token: string,
  ): Promise<OrderDto> {
    return this.ordersService.claim(token, user.id);
  }
}
