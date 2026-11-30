import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../../../core/decorators/current-user.decorator.js';
import { Roles } from '../../../core/decorators/roles.decorator.js';
import { RolesGuard } from '../../../core/guards/roles.guard.js';
import { TenantGuard } from '../../../core/security/tenant.guard.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import { CheckQuota } from '../../plans/decorators/index.js';
import { PlanGuard } from '../../plans/guards/plan.guard.js';
import {
  AppointmentQueryDto,
  AppointmentResponseDto,
  CreateAppointmentDto,
  FreeSlotsQueryDto,
  FreeSlotsResponseDto,
  PaginatedAppointmentsResponseDto,
  UpdateAppointmentDto,
  UpdateAppointmentStatusDto,
} from '../dto/appointments.dto.js';
import { AppointmentsSlotService } from '../services/appointments-slot.service.js';
import { AppointmentsService } from '../services/appointments.service.js';

@ApiTags('Appointments')
@ApiBearerAuth('access-token')
@UseGuards(TenantGuard, RolesGuard, PlanGuard)
@Controller('appointments')
export class AppointmentsController {
  constructor(
    private readonly appointmentsService: AppointmentsService,
    private readonly appointmentsSlotService: AppointmentsSlotService,
  ) {}

  @Get()
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({
    summary: 'Lista citas del negocio con filtros de fecha, recurso y estado',
  })
  @ApiOkResponse({ type: PaginatedAppointmentsResponseDto })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: AppointmentQueryDto,
  ): Promise<PaginatedAppointmentsResponseDto> {
    return this.appointmentsService.list(
      user,
      this.requireTenantId(user),
      query,
    );
  }

  @Get('free-slots')
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({
    summary:
      'Calcula espacios libres por fecha, servicio y recurso (BD + Google Calendar)',
  })
  @ApiOkResponse({ type: FreeSlotsResponseDto })
  findFreeSlots(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: FreeSlotsQueryDto,
  ): Promise<FreeSlotsResponseDto> {
    return this.appointmentsSlotService.findFreeSlots(
      this.requireTenantId(user),
      query,
      user,
    );
  }

  @Get(':id')
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({ summary: 'Obtiene el detalle de una cita' })
  @ApiOkResponse({ type: AppointmentResponseDto })
  getById(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<AppointmentResponseDto> {
    return this.appointmentsService.getById(
      user,
      this.requireTenantId(user),
      id,
    );
  }

  @Post()
  @Roles(UserRole.OWNER)
  @CheckQuota('appointments')
  @ApiOperation({
    summary:
      'Crea una cita validando horario laboral, empalmes y cuota mensual del plan',
  })
  @ApiCreatedResponse({ type: AppointmentResponseDto })
  @ApiConflictResponse({
    description: 'Conflicto de empalme con otra cita o bloqueo externo',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateAppointmentDto,
  ): Promise<AppointmentResponseDto> {
    return this.appointmentsService.create(this.requireTenantId(user), dto);
  }

  @Patch(':id')
  @Roles(UserRole.OWNER)
  @ApiOperation({
    summary: 'Reprograma o edita una cita validando horario y empalmes',
  })
  @ApiOkResponse({ type: AppointmentResponseDto })
  @ApiConflictResponse({
    description: 'Conflicto de empalme con otra cita o bloqueo externo',
  })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateAppointmentDto,
  ): Promise<AppointmentResponseDto> {
    return this.appointmentsService.update(
      this.requireTenantId(user),
      id,
      dto,
    );
  }

  @Patch(':id/status')
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({
    summary:
      'Actualiza el estado de una cita respetando la maquina de estados y permisos',
  })
  @ApiOkResponse({ type: AppointmentResponseDto })
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateAppointmentStatusDto,
  ): Promise<AppointmentResponseDto> {
    return this.appointmentsService.updateStatus(
      user,
      this.requireTenantId(user),
      id,
      dto.status,
    );
  }

  private requireTenantId(user: AuthenticatedUser): string {
    if (!user.tenantId) {
      throw new BadRequestException(
        'La cuenta no tiene un negocio (tenant) asignado',
      );
    }
    return user.tenantId;
  }
}
