import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { Public } from '../common/decorators/public.decorator';
import { TestPaymentDto } from './dto/payment.dto';
import { OrderPaymentsService } from './order-payments.service';

// Страница «Тестовая оплата» играет роль банка. С настоящим провайдером этот
// контроллер убрать: иначе заказ можно «оплатить» без денег.
@ApiTags('payments')
@ApiNotFoundResponse({ description: 'Оплата не найдена' })
@Controller('payments/test/:externalId')
export class TestPaymentsController {
  constructor(private readonly paymentsService: OrderPaymentsService) {}

  @Get()
  @Public()
  @ApiOperation({ summary: 'Тестовая оплата: сумма и способ' })
  @ApiOkResponse({ type: TestPaymentDto })
  find(@Param('externalId') externalId: string): Promise<TestPaymentDto> {
    return this.paymentsService.testPayment(externalId);
  }

  @Post('confirm')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Тестовая оплата прошла' })
  @ApiOkResponse({ type: TestPaymentDto })
  async confirm(
    @Param('externalId') externalId: string,
  ): Promise<TestPaymentDto> {
    await this.paymentsService.confirm(externalId);
    return this.paymentsService.testPayment(externalId);
  }

  @Post('decline')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Гость отказался от тестовой оплаты' })
  @ApiOkResponse({ type: TestPaymentDto })
  async decline(
    @Param('externalId') externalId: string,
  ): Promise<TestPaymentDto> {
    await this.paymentsService.decline(externalId);
    return this.paymentsService.testPayment(externalId);
  }
}
