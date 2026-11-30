import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BusinessType } from '@prisma/client';
import {
  IsBoolean,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { TenantProfileView } from '../entities/tenant-profile.entity.js';

export class UpdateTenantProfileDto {
  @ApiPropertyOptional({ example: 'Barberia Central' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ example: 'Cliente' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  customerLabel?: string;

  @ApiPropertyOptional({ example: 'Barbero' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  resourceLabel?: string;

  @ApiPropertyOptional({ example: 'Av. Reforma 222, Cuauhtemoc, CDMX' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @ApiPropertyOptional({ example: 'ChIJN1t_tDeuEmsRUsoyG83frY4' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  googlePlaceId?: string;

  @ApiPropertyOptional({ example: 19.42847 })
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @ApiPropertyOptional({ example: -99.16368 })
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number;

  @ApiPropertyOptional({ example: 'Porton negro junto a la cafeteria' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  arrivalNotes?: string;

  @ApiPropertyOptional({
    example: '012180001234567890',
    description: 'CLABE interbancaria de 18 digitos (se almacena cifrada con AES-256-GCM)',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{18}$/, {
    message: 'La CLABE bancaria debe contener exactamente 18 digitos numericos',
  })
  bankClabe?: string;

  @ApiPropertyOptional({
    description: 'Si es true (por defecto) valida y normaliza contra Google Maps Geocoding API',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  verifyWithGoogleMaps?: boolean;
}

export class TenantProfileResponseDto implements TenantProfileView {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty()
  slug: string;

  @ApiProperty({ enum: BusinessType })
  businessType: BusinessType;

  @ApiProperty()
  customerLabel: string;

  @ApiProperty()
  resourceLabel: string;

  @ApiPropertyOptional({ nullable: true })
  address: string | null;

  @ApiPropertyOptional({ nullable: true })
  googlePlaceId: string | null;

  @ApiPropertyOptional({ nullable: true })
  lat: number | null;

  @ApiPropertyOptional({ nullable: true })
  lng: number | null;

  @ApiPropertyOptional({ nullable: true })
  arrivalNotes: string | null;

  @ApiProperty()
  hasBankClabe: boolean;

  @ApiPropertyOptional({ nullable: true, example: '••••••••••••••7890' })
  bankClabeMasked: string | null;

  @ApiPropertyOptional({ nullable: true })
  logoUrl: string | null;

  @ApiProperty()
  onboardingCompleted: boolean;

  @ApiProperty()
  isActive: boolean;

  @ApiProperty()
  updatedAt: Date;
}
