import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BusinessType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import type { WeeklyWorkingHours } from '../entities/business-template.entity.js';

export class OnboardingTimeSlotDto {
  @ApiProperty({ example: '09:00' })
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'La hora debe tener formato HH:mm',
  })
  start: string;

  @ApiProperty({ example: '19:00' })
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'La hora debe tener formato HH:mm',
  })
  end: string;
}

export class OnboardingServiceInputDto {
  @ApiProperty({ example: 'Corte de cabello' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  @ApiPropertyOptional({ example: 'Corte clasico o moderno' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @ApiProperty({ example: 30 })
  @IsInt()
  @Min(5)
  durationMin: number;

  @ApiPropertyOptional({ example: 5, default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  bufferMin?: number;

  @ApiProperty({ example: 220 })
  @IsNumber()
  @Min(0)
  price: number;

  @ApiPropertyOptional({ example: 50, nullable: true })
  @IsOptional()
  @IsNumber()
  @Min(0)
  depositAmount?: number | null;

  @ApiPropertyOptional({ example: '#2B2D31' })
  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  color?: string;
}

export class OnboardingResourceInputDto {
  @ApiProperty({ example: 'Mateo Barbero' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({ example: '#FFC93C' })
  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  color?: string;
}

export class CompleteOnboardingDto {
  @ApiProperty({ enum: BusinessType, example: BusinessType.CLINIC })
  @IsEnum(BusinessType)
  businessType: BusinessType;

  @ApiPropertyOptional({ example: 'Paciente' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  customerLabel?: string;

  @ApiPropertyOptional({ example: 'Doctor' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  resourceLabel?: string;

  @ApiPropertyOptional({
    description: 'Horarios semanales por dia (lunes a domingo)',
  })
  @IsOptional()
  @IsObject()
  workingHours?: WeeklyWorkingHours;

  @ApiPropertyOptional({ type: [OnboardingResourceInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => OnboardingResourceInputDto)
  resources?: OnboardingResourceInputDto[];

  @ApiPropertyOptional({ type: [OnboardingServiceInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => OnboardingServiceInputDto)
  services?: OnboardingServiceInputDto[];
}

export class CompleteOnboardingResponseDto {
  @ApiProperty()
  tenantId: string;

  @ApiProperty({ enum: BusinessType })
  businessType: BusinessType;

  @ApiProperty()
  customerLabel: string;

  @ApiProperty()
  resourceLabel: string;

  @ApiProperty()
  onboardingCompleted: boolean;

  @ApiProperty()
  resourcesCreated: number;

  @ApiProperty()
  servicesCreated: number;
}
