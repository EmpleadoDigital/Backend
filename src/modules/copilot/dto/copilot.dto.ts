import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CopilotChatDto {
  @ApiProperty({
    description: 'Orden en lenguaje natural del dueno para el Copiloto Gemini',
    example:
      'Confirma las citas de manana con pin de ubicacion, cobra adeudos pendientes y sugiere una promo para huecos libres.',
  })
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  prompt!: string;

  @ApiPropertyOptional({
    description: 'ID de sesion existente para continuar la conversacion',
  })
  @IsOptional()
  @IsString()
  sessionId?: string;
}

export class ExecuteConfirmationItemDto {
  @IsString()
  appointmentId!: string;

  @IsOptional()
  @IsString()
  messageText?: string;

  @IsOptional()
  @IsBoolean()
  includeLocationPin?: boolean;

  @IsBoolean()
  selected!: boolean;
}

export class ExecutePaymentItemDto {
  @IsOptional()
  @IsString()
  appointmentId?: string;

  @IsString()
  customerId!: string;

  @IsOptional()
  @IsString()
  messageText?: string;

  @IsOptional()
  @IsBoolean()
  includePaypalLink?: boolean;

  @IsBoolean()
  selected!: boolean;
}

export class ExecutePromotionRecipientDto {
  @IsString()
  customerId!: string;

  @IsBoolean()
  selected!: boolean;
}

export class ExecutePromotionItemDto {
  @IsString()
  title!: string;

  @IsString()
  messageTemplate!: string;

  @IsBoolean()
  selected!: boolean;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExecutePromotionRecipientDto)
  recipients!: ExecutePromotionRecipientDto[];
}

export class ExecuteCopilotPlanDto {
  @ApiPropertyOptional({ type: [ExecuteConfirmationItemDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExecuteConfirmationItemDto)
  confirmations?: ExecuteConfirmationItemDto[];

  @ApiPropertyOptional({ type: [ExecutePaymentItemDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExecutePaymentItemDto)
  payments?: ExecutePaymentItemDto[];

  @ApiPropertyOptional({ type: [ExecutePromotionItemDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExecutePromotionItemDto)
  promotions?: ExecutePromotionItemDto[];
}
