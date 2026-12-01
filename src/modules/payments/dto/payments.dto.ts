import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  Min,
} from 'class-validator';

export class RegisterManualPaymentDto {
  @ApiProperty()
  @IsString()
  appointmentId!: string;

  @ApiProperty({ example: 350 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @ApiPropertyOptional({ example: 'MXN', default: 'MXN' })
  @IsOptional()
  @IsString()
  currency?: string;
}

export class CreatePayPalOrderDto {
  @ApiProperty()
  @IsString()
  appointmentId!: string;

  @ApiPropertyOptional({
    example: 250,
    description: 'Monto a cobrar; por defecto el saldo pendiente de la cita',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  amount?: number;

  @ApiPropertyOptional({ example: 'MXN', default: 'MXN' })
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl({ require_tld: false })
  returnUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl({ require_tld: false })
  cancelUrl?: string;
}

export class CapturePayPalOrderDto {
  @ApiProperty({ example: '5O190127TN364715T' })
  @IsString()
  paypalOrderId!: string;
}

export class SendPaymentReminderDto {
  @ApiPropertyOptional({
    default: true,
    description: 'Si es true y el cobro no tiene orden PayPal, crea una en PayPal Sandbox',
  })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  includePayPalLink?: boolean;

  @ApiPropertyOptional({
    default: false,
    description: 'Incluye la CLABE bancaria descifrada si el negocio la configuro',
  })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  includeBankClabe?: boolean;

  @ApiPropertyOptional({
    description: 'Nota o detalle personalizado del recordatorio',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  customMessage?: string;
}
