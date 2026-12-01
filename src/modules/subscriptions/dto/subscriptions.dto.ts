import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PlanCode } from '@prisma/client';
import { IsEnum, IsOptional, IsString, IsUrl, MaxLength } from 'class-validator';

export class CreatePayPalSubscriptionDto {
  @ApiProperty({ enum: [PlanCode.BASIC, PlanCode.PRO], example: PlanCode.PRO })
  @IsEnum(PlanCode)
  planCode!: PlanCode;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl({ require_tld: false })
  returnUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl({ require_tld: false })
  cancelUrl?: string;
}

export class ActivatePayPalSubscriptionDto {
  @ApiProperty({ example: 'I-BW452GLLEP1G' })
  @IsString()
  paypalSubscriptionId!: string;

  @ApiPropertyOptional({ enum: PlanCode })
  @IsOptional()
  @IsEnum(PlanCode)
  planCode?: PlanCode;
}

export class CapturePayPalSubscriptionOrderDto {
  @ApiProperty({ example: '5O190127TN364715T' })
  @IsString()
  paypalOrderId!: string;

  @ApiPropertyOptional({ enum: PlanCode })
  @IsOptional()
  @IsEnum(PlanCode)
  planCode?: PlanCode;
}

export class CancelSubscriptionDto {
  @ApiPropertyOptional({ example: 'Cambio de necesidades del negocio' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}
