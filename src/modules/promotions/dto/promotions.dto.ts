import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CampaignSource, PromotionSegment } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export function normalizePromotionSegment(
  raw?: string,
): PromotionSegment {
  const upper = raw?.trim().toUpperCase();
  switch (upper) {
    case 'FRECUENTE':
    case 'FRECUENTES':
    case 'FREQUENT':
      return PromotionSegment.FREQUENT;
    case 'INACTIVO':
    case 'INACTIVOS':
    case 'INACTIVE':
      return PromotionSegment.INACTIVE;
    case 'PERSONALIZADO':
    case 'CUSTOM':
      return PromotionSegment.CUSTOM;
    case 'TODOS':
    case 'ALL':
    default:
      return PromotionSegment.ALL;
  }
}

export class PreviewAudienceQueryDto {
  @ApiPropertyOptional({
    example: 'FREQUENT',
    description: 'ALL/TODOS, FREQUENT/FRECUENTE, INACTIVE/INACTIVO, CUSTOM',
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? normalizePromotionSegment(value) : value,
  )
  @IsEnum(PromotionSegment)
  segment?: PromotionSegment;

  @ApiPropertyOptional({ example: 'VIP' })
  @IsOptional()
  @IsString()
  tag?: string;

  @ApiPropertyOptional({ example: 30, default: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  inactiveDays?: number;

  @ApiPropertyOptional({ example: 2, default: 2 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  minAppointments?: number;

  @ApiPropertyOptional({
    description: 'Lista de customerId separados por coma para segmento CUSTOM',
  })
  @IsOptional()
  @IsString()
  customerIds?: string;
}

export class CreatePromotionDto {
  @ApiProperty({ example: 'Promo Jueves de Corte 15%' })
  @IsString()
  @MaxLength(140)
  title!: string;

  @ApiProperty({
    example: 'Tenemos espacios libres manana con 15% de descuento en tu cita.',
  })
  @IsString()
  @MaxLength(1000)
  messageTemplate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  discountRuleId?: string;

  @ApiPropertyOptional({ enum: PromotionSegment, default: PromotionSegment.ALL })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? normalizePromotionSegment(value) : value,
  )
  @IsEnum(PromotionSegment)
  targetSegment?: PromotionSegment;

  @ApiPropertyOptional({ example: '2026-12-03T16:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  slotStart?: string;

  @ApiPropertyOptional({ example: '2026-12-03T18:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  slotEnd?: string;

  @ApiPropertyOptional({ enum: CampaignSource, default: CampaignSource.MANUAL })
  @IsOptional()
  @IsEnum(CampaignSource)
  source?: CampaignSource;
}

export class SendPromotionDto {
  @ApiPropertyOptional({
    description: 'Envio individual manual (habilitado en BASIC y PRO)',
  })
  @IsOptional()
  @IsString()
  recipientCustomerId?: string;

  @ApiPropertyOptional({
    type: [String],
    description: 'Destinatarios seleccionados manualmente',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  customerIds?: string[];

  @ApiPropertyOptional({ example: 'VIP' })
  @IsOptional()
  @IsString()
  tag?: string;

  @ApiPropertyOptional({ example: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  inactiveDays?: number;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  minAppointments?: number;
}
