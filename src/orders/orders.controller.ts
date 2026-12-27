import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

import type { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { CreateOrderDto, UpdateOrderStatusDto } from './dto/order-request.dto';
import {
  OrderDto,
  RepeatOrderDto,
  StaffOrderDto,
} from './dto/order-response.dto';
import { PickupDto } from './dto/payment.dto';
import { ORDER_THROTTLE } from './order-throttle';
import { OrdersService } from './orders.service';
import { RepeatOrderService } from './repeat-order.service';

@ApiTags('orders')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'Нужно войти' })
@ApiForbiddenResponse({ description: 'Недостаточно прав' })
@Controller('orders')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly repeatService: RepeatOrderService,
  ) {}

  // Без входа: гость оставляет телефон, а заказ видит по секрету ссылки.
  @Post()
  @OptionalAuth()
  @UseGuards(ThrottlerGuard)
  @Throttle(ORDER_THROTTLE)
  @ApiOperation({ summary: 'Предзаказ гостя или клиента; дальше — оплата' })
  @ApiTooManyRequestsResponse({ description: 'Слишком много попыток' })
  @ApiCreatedResponse({ type: OrderDto })
  @ApiBadRequestResponse({ description: 'Ошибка в корзине или времени' })
  @ApiConflictResponse({ description: 'Позиции нет в меню или в наличии' })
  create(
    @CurrentUser() user: AuthUser | undefined,
    @Body() dto: CreateOrderDto,
  ): Promise<OrderDto> {
    return this.ordersService.create(user, dto);
  }

  // Только свои заказы: userId — из токена, не из запроса.
  @Get('my')
  @Roles('client')
  @ApiOperation({ summary: 'Мои заказы, последние 20' })
  @ApiOkResponse({ type: [OrderDto] })
  findMine(@CurrentUser() user: AuthUser): Promise<OrderDto[]> {
    return this.ordersService.findMine(user.id);
  }

  @Get('my/repeat')
  @Roles('client')
  @ApiOperation({
    summary:
      'Последний заказ для «Повторить»: строки и можно ли собрать их по текущему меню',
  })
  @ApiOkResponse({ type: RepeatOrderDto })
  repeatLast(@CurrentUser() user: AuthUser): Promise<RepeatOrderDto> {
    return this.repeatService.lastOf(user.id);
  }

  @Get('queue')
  @Roles('barista', 'manager', 'admin')
  @ApiOperation({ summary: 'Очередь: активные заказы, старые сверху' })
  @ApiOkResponse({ type: [StaffOrderDto] })
  findQueue(): Promise<StaffOrderDto[]> {
    return this.ordersService.findQueue();
  }

  @Post('pickup')
  @Roles('barista', 'manager', 'admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Выдать готовый заказ по коду гостя' })
  @ApiOkResponse({ type: StaffOrderDto })
  @ApiNotFoundResponse({ description: 'Заказа с таким кодом нет' })
  @ApiConflictResponse({ description: 'Заказ ещё не готов' })
  pickUp(@Body() dto: PickupDto): Promise<StaffOrderDto> {
    return this.ordersService.pickUp(dto.code);
  }

  @Patch(':id/status')
  @Roles('barista', 'manager', 'admin')
  @ApiOperation({ summary: 'Сменить статус по допустимому переходу' })
  @ApiOkResponse({ type: StaffOrderDto })
  @ApiNotFoundResponse({ description: 'Заказ не найден' })
  @ApiConflictResponse({
    description: 'Недопустимый переход или заказ уже изменён',
  })
  changeStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateOrderStatusDto,
  ): Promise<StaffOrderDto> {
    return this.ordersService.changeStatus(id, dto.status);
  }
}
