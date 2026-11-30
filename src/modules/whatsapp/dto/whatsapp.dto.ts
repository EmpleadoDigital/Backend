import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MessageDeliveryStatus, MessageType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class InteractiveButtonDto {
  @ApiProperty({ example: 'CONFIRMAR' })
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  id: string;

  @ApiProperty({ example: 'Confirmar' })
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  title: string;
}

export class SendTemplateMessageDto {
  @ApiProperty({ example: '+525512345678' })
  @IsString()
  to: string;

  @ApiProperty({ example: 'confirmacion_cita' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  templateName: string;

  @ApiPropertyOptional({ example: 'es_MX', default: 'es_MX' })
  @IsOptional()
  @IsString()
  languageCode?: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['Ana Perez', 'Corte', '01/12/2026 10:00'],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  bodyParameters?: string[];
}

export class SendInteractiveMessageDto {
  @ApiProperty({ example: '+525512345678' })
  @IsString()
  to: string;

  @ApiProperty({
    example: 'Hola Ana, confirmas tu cita de Corte manana a las 10:00?',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(1024)
  bodyText: string;

  @ApiPropertyOptional({ example: 'Responde tocando un boton' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  footerText?: string;

  @ApiProperty({ type: [InteractiveButtonDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => InteractiveButtonDto)
  buttons: InteractiveButtonDto[];
}

export class SendTextMessageDto {
  @ApiProperty({ example: '+525512345678' })
  @IsString()
  to: string;

  @ApiProperty({ example: 'Te esperamos en 15 minutos.' })
  @IsString()
  @MinLength(1)
  @MaxLength(4096)
  text: string;
}

export class SendLocationMessageDto {
  @ApiProperty({ example: '+525512345678' })
  @IsString()
  to: string;

  @ApiProperty({ example: 19.432608 })
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude: number;

  @ApiProperty({ example: -99.133209 })
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude: number;

  @ApiProperty({ example: 'Barberia Centro' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name: string;

  @ApiPropertyOptional({ example: 'Av. Reforma 100, CDMX' })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  address?: string;
}

export class SendMessageResultDto {
  @ApiProperty()
  messageLogId: string;

  @ApiProperty()
  conversationId: string;

  @ApiPropertyOptional({ nullable: true })
  metaMessageId: string | null;

  @ApiProperty({ enum: MessageType })
  messageType: MessageType;

  @ApiProperty({ enum: MessageDeliveryStatus })
  deliveryStatus: MessageDeliveryStatus;

  @ApiProperty()
  recipientE164: string;
}
