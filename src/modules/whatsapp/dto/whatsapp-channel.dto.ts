import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import type { SyncedWhatsAppTemplate } from '../entities/whatsapp.types.js';

export class UpsertWhatsAppChannelDto {
  @ApiProperty({ example: '1447061691832359' })
  @IsString()
  @MinLength(4)
  @MaxLength(64)
  phoneNumberId: string;

  @ApiProperty({ example: '1800651311036385' })
  @IsString()
  @MinLength(4)
  @MaxLength(64)
  wabaId: string;

  @ApiPropertyOptional({ example: '+1 555-174-6877' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  displayPhone?: string;

  @ApiProperty({
    description: 'Token de acceso de Meta Cloud API (se cifra con AES-256-GCM)',
  })
  @IsString()
  @MinLength(16)
  accessToken: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class WhatsAppChannelResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  tenantId: string;

  @ApiProperty()
  phoneNumberId: string;

  @ApiProperty()
  wabaId: string;

  @ApiProperty()
  displayPhone: string;

  @ApiProperty()
  hasAccessToken: boolean;

  @ApiProperty()
  webhookVerified: boolean;

  @ApiProperty()
  isActive: boolean;

  @ApiPropertyOptional({ type: Object, nullable: true })
  templatesSynced: Record<string, unknown> | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}

export class SyncTemplatesResponseDto {
  @ApiProperty()
  totalSynced: number;

  @ApiProperty()
  syncedAt: string;

  @ApiProperty()
  keyTemplates: Record<string, string>;

  @ApiProperty({ type: [Object] })
  templates: SyncedWhatsAppTemplate[];
}

export class TestSendWhatsAppDto {
  @ApiProperty({ example: '+524281073036' })
  @IsString()
  to: string;

  @ApiPropertyOptional({ example: 'hello_world', default: 'hello_world' })
  @IsOptional()
  @IsString()
  templateName?: string;

  @ApiPropertyOptional({ example: 'en_US', default: 'en_US' })
  @IsOptional()
  @IsString()
  languageCode?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  bodyParameters?: string[];
}
