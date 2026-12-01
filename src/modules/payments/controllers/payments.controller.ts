import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../../../core/decorators/current-user.decorator.js';
import { Roles } from '../../../core/decorators/roles.decorator.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import { RequiresFeature } from '../../plans/decorators/index.js';
import { PlanGuard } from '../../plans/guards/plan.guard.js';
import {
  CreatePayPalOrderDto,
  RegisterManualPaymentDto,
  SendPaymentReminderDto,
} from '../dto/payments.dto.js';
import { PaymentsService } from '../services/payments.service.js';

@ApiTags('Payments')
@ApiBearerAuth('access-token')
@Roles(UserRole.OWNER)
@UseGuards(PlanGuard)
@RequiresFeature('payment_reminders')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  private requireTenantId(user: AuthenticatedUser): string {
    if (!user.tenantId) {
      throw new ForbiddenException('Se requiere un negocio asociado');
    }
    return user.tenantId;
  }

  @Get('pending')
  @ApiOperation({ summary: 'Listar citas con adeudo pendiente (UNPAID / PARTIAL)' })
  listPending(@CurrentUser() user: AuthenticatedUser) {
    return this.paymentsService.listPending(this.requireTenantId(user));
  }

  @Get()
  @ApiOperation({ summary: 'Listar historial de pagos registrados' })
  listRecords(@CurrentUser() user: AuthenticatedUser) {
    return this.paymentsService.listRecords(this.requireTenantId(user));
  }

  @Post('manual')
  @ApiOperation({ summary: 'Registrar abono o liquidacion manual de una cita' })
  registerManual(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RegisterManualPaymentDto,
  ) {
    return this.paymentsService.registerManual(
      this.requireTenantId(user),
      dto,
    );
  }

  @Post('paypal/create-order')
  @ApiOperation({
    summary:
      'Crea una orden real de PayPal REST API v2 Sandbox en MXN y devuelve approvalUrl',
  })
  createPayPalOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePayPalOrderDto,
  ) {
    return this.paymentsService.createPayPalOrder(
      this.requireTenantId(user),
      dto,
    );
  }

  @Post(':id/send-reminder')
  @ApiOperation({
    summary:
      'Envia recordatorio de cobro por Meta WhatsApp con enlace PayPal Sandbox o CLABE descifrada',
  })
  sendReminder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: SendPaymentReminderDto,
  ) {
    return this.paymentsService.sendPaymentReminder(
      this.requireTenantId(user),
      id,
      dto,
    );
  }
}
