import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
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
