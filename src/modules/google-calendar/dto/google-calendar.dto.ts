import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class AuthUrlQueryDto {
  @ApiPropertyOptional({
    description: 'ID de recurso para multicalendario (solo Plan PRO)',
  })
  @IsOptional()
  @IsString()
  resourceId?: string;
}

export class AuthUrlResponseDto {
  @ApiProperty()
  url: string;

  @ApiProperty()
  state: string;
}

export class OAuthCallbackQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  code?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  state?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  error?: string;
}

export class SyncCalendarDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  connectionId?: string;
}

export class GoogleCalendarConnectionResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  tenantId: string;

  @ApiPropertyOptional({ nullable: true })
  resourceId: string | null;

  @ApiProperty()
  googleEmail: string;

  @ApiProperty()
  calendarId: string;

  @ApiPropertyOptional({ nullable: true })
  tokenExpiresAt: Date | null;

  @ApiPropertyOptional({ nullable: true })
  watchChannelId: string | null;

  @ApiPropertyOptional({ nullable: true })
  watchExpiresAt: Date | null;

  @ApiPropertyOptional({ nullable: true })
  lastSyncedAt: Date | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}

export class GoogleCalendarSyncResultDto {
  @ApiProperty()
  connectionsSynced: number;

  @ApiProperty()
  eventsProcessed: number;

  @ApiProperty()
  appointmentsUpdated: number;

  @ApiProperty()
  externalBusyBlocksCached: number;
}
