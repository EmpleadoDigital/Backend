import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class ListConversationsQueryDto {
  @ApiPropertyOptional({
    description: 'Filtrar solo conversaciones escaladas (automationPaused=true)',
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  escalatedOnly?: boolean;
}

export class ReplyConversationDto {
  @ApiPropertyOptional({
    description: 'Texto libre a enviar cuando la ventana de 24h esta abierta',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(4096)
  text?: string;

  @ApiPropertyOptional({
    description: 'Nombre de plantilla oficial cuando la ventana de 24h expiro',
  })
  @IsOptional()
  @IsString()
  templateName?: string;

  @ApiPropertyOptional({
    description: 'Parametros de la plantilla oficial',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  bodyParameters?: string[];
}
