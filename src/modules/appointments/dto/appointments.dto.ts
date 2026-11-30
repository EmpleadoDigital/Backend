import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AppointmentPaymentStatus,
  AppointmentStatus,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class AppointmentQueryDto {
  @ApiPropertyOptional({ example: '2026-12-01T00:00:00-06:00' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-31T23:59:59-06:00' })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  resourceId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerId?: string;

  @ApiPropertyOptional({ enum: AppointmentStatus })
  @IsOptional()
  @IsEnum(AppointmentStatus)
  status?: AppointmentStatus;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number = 50;
}

export class CreateAppointmentDto {
  @ApiProperty()
  @IsString()
  customerId: string;

  @ApiProperty()
  @IsString()
  resourceId: string;

  @ApiProperty()
  @IsString()
  serviceId: string;

  @ApiProperty({ example: '2026-12-01T10:00:00-06:00' })
  @IsDateString()
  startAt: string;

  @ApiPropertyOptional({ example: '2026-12-01T10:45:00-06:00' })
  @IsOptional()
  @IsDateString()
  endAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  recoveredFromSlot?: boolean;
}

export class UpdateAppointmentDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  resourceId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  serviceId?: string;

  @ApiPropertyOptional({ example: '2026-12-01T11:00:00-06:00' })
  @IsOptional()
  @IsDateString()
  startAt?: string;

  @ApiPropertyOptional({ example: '2026-12-01T11:45:00-06:00' })
  @IsOptional()
  @IsDateString()
  endAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpdateAppointmentStatusDto {
  @ApiProperty({ enum: AppointmentStatus })
  @IsEnum(AppointmentStatus)
  status: AppointmentStatus;
}

export class AppointmentRelationSummaryDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;
}

export class AppointmentCustomerSummaryDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  fullName: string;

  @ApiProperty()
  phone: string;
}

export class AppointmentResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  tenantId: string;

  @ApiProperty()
  customerId: string;

  @ApiProperty()
  resourceId: string;

  @ApiProperty()
  serviceId: string;

  @ApiProperty()
  startAt: Date;

  @ApiProperty()
  endAt: Date;

  @ApiProperty({ enum: AppointmentStatus })
  status: AppointmentStatus;

  @ApiProperty({ enum: AppointmentPaymentStatus })
  paymentStatus: AppointmentPaymentStatus;

  @ApiProperty()
  priceTotal: number;

  @ApiProperty()
  amountPaid: number;

  @ApiPropertyOptional({ nullable: true })
  googleEventId: string | null;

  @ApiProperty()
  recoveredFromSlot: boolean;

  @ApiPropertyOptional({ nullable: true })
  notes: string | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  @ApiPropertyOptional({ type: AppointmentCustomerSummaryDto })
  customer?: AppointmentCustomerSummaryDto;

  @ApiPropertyOptional({ type: AppointmentRelationSummaryDto })
  resource?: AppointmentRelationSummaryDto;

  @ApiPropertyOptional({ type: AppointmentRelationSummaryDto })
  service?: AppointmentRelationSummaryDto;
}

export class PaginatedAppointmentsResponseDto {
  @ApiProperty({ type: [AppointmentResponseDto] })
  data: AppointmentResponseDto[];

  @ApiProperty()
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export class FreeSlotsQueryDto {
  @ApiProperty({ example: '2026-12-01' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'date debe tener formato YYYY-MM-DD',
  })
  date: string;

  @ApiProperty()
  @IsString()
  serviceId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  resourceId?: string;

  @ApiPropertyOptional({ minimum: 5, maximum: 120 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(5)
  @Max(120)
  stepMin?: number;

  @ApiPropertyOptional({ example: 'America/Mexico_City' })
  @IsOptional()
  @IsString()
  timezone?: string;
}

export class FreeSlotItemDto {
  @ApiProperty()
  resourceId: string;

  @ApiProperty()
  resourceName: string;

  @ApiProperty()
  startAt: Date;

  @ApiProperty()
  endAt: Date;

  @ApiProperty({ example: '09:00' })
  startTimeLocal: string;

  @ApiProperty({ example: '09:45' })
  endTimeLocal: string;
}

export class FreeSlotsResponseDto {
  @ApiProperty({ example: '2026-12-01' })
  date: string;

  @ApiProperty({ example: 'America/Mexico_City' })
  timezone: string;

  @ApiProperty()
  serviceId: string;

  @ApiProperty()
  durationMin: number;

  @ApiProperty()
  bufferMin: number;

  @ApiProperty()
  resourcesCount: number;

  @ApiProperty({ type: [FreeSlotItemDto] })
  slots: FreeSlotItemDto[];
}
