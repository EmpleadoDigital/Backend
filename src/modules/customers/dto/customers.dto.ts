import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateCustomerDto {
  @ApiProperty({ example: 'Juan Perez' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName: string;

  @ApiProperty({ example: '5512345678' })
  @IsString()
  @MinLength(8)
  @MaxLength(30)
  phone: string;

  @ApiPropertyOptional({ example: 'juan@correo.mx' })
  @IsOptional()
  @IsEmail()
  @MaxLength(180)
  email?: string;

  @ApiPropertyOptional({ type: [String], example: ['FRECUENTE'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional({ example: 'Prefiere citas por la manana' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class UpdateCustomerDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(30)
  phone?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsEmail()
  @MaxLength(180)
  email?: string | null;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;
}

export class CustomerQueryDto {
  @ApiPropertyOptional({ description: 'Busqueda por nombre, telefono o email' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ description: 'Filtrar por etiqueta (ej. FRECUENTE, ADEUDO)' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  tag?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class CustomerResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  tenantId: string;

  @ApiProperty()
  fullName: string;

  @ApiProperty({ example: '+525512345678' })
  phone: string;

  @ApiPropertyOptional({ nullable: true })
  email: string | null;

  @ApiProperty({ type: [String] })
  tags: string[];

  @ApiPropertyOptional({ nullable: true })
  notes: string | null;

  @ApiProperty()
  totalVisits: number;

  @ApiPropertyOptional({ nullable: true })
  lastVisitAt: Date | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}

export class PaginatedCustomersResponseDto {
  @ApiProperty({ type: [CustomerResponseDto] })
  data: CustomerResponseDto[];

  @ApiProperty()
  total: number;

  @ApiProperty()
  page: number;

  @ApiProperty()
  limit: number;
}

export class CustomerTimelineSummaryDto {
  @ApiProperty({ example: 1450 })
  totalSpent: number;

  @ApiProperty({ example: 250 })
  pendingBalance: number;

  @ApiProperty()
  totalAppointments: number;

  @ApiProperty()
  completedAppointments: number;

  @ApiProperty()
  noShows: number;

  @ApiProperty({ example: 90 })
  attendanceRate: number;
}

export class CustomerTimelineEventDto {
  @ApiProperty({ enum: ['APPOINTMENT', 'SALE', 'PAYMENT'] })
  kind: 'APPOINTMENT' | 'SALE' | 'PAYMENT';

  @ApiProperty()
  id: string;

  @ApiProperty()
  occurredAt: Date;

  @ApiProperty()
  title: string;

  @ApiProperty()
  status: string;

  @ApiProperty({ example: 250 })
  amount: number;

  @ApiPropertyOptional()
  metadata?: Record<string, unknown>;
}

export class CustomerTimelineResponseDto {
  @ApiProperty({ type: CustomerResponseDto })
  customer: CustomerResponseDto;

  @ApiProperty({ type: CustomerTimelineSummaryDto })
  summary: CustomerTimelineSummaryDto;

  @ApiProperty({ type: [CustomerTimelineEventDto] })
  timeline: CustomerTimelineEventDto[];
}
