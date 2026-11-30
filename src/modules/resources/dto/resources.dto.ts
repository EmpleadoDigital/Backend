import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import type { WeeklyWorkingHours } from '../../onboarding/entities/business-template.entity.js';

export class WorkingHourRangeDto {
  @ApiProperty({ example: '09:00' })
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'La hora debe tener formato HH:mm',
  })
  start: string;

  @ApiProperty({ example: '18:00' })
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'La hora debe tener formato HH:mm',
  })
  end: string;
}

export class WeeklyWorkingHoursDto implements WeeklyWorkingHours {
  @ApiProperty({ type: [WorkingHourRangeDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkingHourRangeDto)
  monday: WorkingHourRangeDto[];

  @ApiProperty({ type: [WorkingHourRangeDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkingHourRangeDto)
  tuesday: WorkingHourRangeDto[];

  @ApiProperty({ type: [WorkingHourRangeDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkingHourRangeDto)
  wednesday: WorkingHourRangeDto[];

  @ApiProperty({ type: [WorkingHourRangeDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkingHourRangeDto)
  thursday: WorkingHourRangeDto[];

  @ApiProperty({ type: [WorkingHourRangeDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkingHourRangeDto)
  friday: WorkingHourRangeDto[];

  @ApiProperty({ type: [WorkingHourRangeDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkingHourRangeDto)
  saturday: WorkingHourRangeDto[];

  @ApiProperty({ type: [WorkingHourRangeDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkingHourRangeDto)
  sunday: WorkingHourRangeDto[];
}

export class CreateResourceDto {
  @ApiProperty({ example: 'Mateo Barbero' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({ example: 'Barbero' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  typeLabel?: string;

  @ApiPropertyOptional({ example: '#FFC93C', default: '#FFC93C' })
  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  color?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  userId?: string;

  @ApiPropertyOptional({ type: WeeklyWorkingHoursDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => WeeklyWorkingHoursDto)
  workingHours?: WeeklyWorkingHoursDto;
}

export class UpdateResourceDto {
  @ApiPropertyOptional({ example: 'Mateo Barbero' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ example: 'Barbero' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  typeLabel?: string;

  @ApiPropertyOptional({ example: '#2B2D31' })
  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  color?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  userId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateResourceHoursDto {
  @ApiProperty({ type: WeeklyWorkingHoursDto })
  @IsObject()
  @ValidateNested()
  @Type(() => WeeklyWorkingHoursDto)
  workingHours: WeeklyWorkingHoursDto;
}

export class CreateStaffUserDto {
  @ApiProperty({ example: 'Mateo Ramirez' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName: string;

  @ApiProperty({ example: 'mateo@barberia.mx' })
  @IsEmail()
  @MaxLength(180)
  email: string;

  @ApiPropertyOptional({ example: '+525511223344' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @ApiProperty({
    example: 'StaffPass123',
    minLength: 8,
    maxLength: 128,
  })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/, {
    message:
      'La contrasena debe incluir al menos una mayuscula, una minuscula y un numero',
  })
  password: string;

  @ApiPropertyOptional({
    description: 'ID de recurso existente al que se vincula el colaborador',
  })
  @IsOptional()
  @IsString()
  resourceId?: string;
}

export class StaffUserResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  email: string;

  @ApiProperty()
  fullName: string;

  @ApiPropertyOptional({ nullable: true })
  phone: string | null;

  @ApiProperty()
  role: string;

  @ApiProperty()
  isActive: boolean;

  @ApiPropertyOptional({ nullable: true })
  resourceId: string | null;
}

export class ResourceResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  tenantId: string;

  @ApiPropertyOptional({ nullable: true })
  userId: string | null;

  @ApiProperty()
  name: string;

  @ApiProperty()
  typeLabel: string;

  @ApiProperty()
  color: string;

  @ApiProperty()
  workingHoursJson: unknown;

  @ApiProperty()
  isActive: boolean;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}
