import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
} from 'class-validator';

export class SetupTwoFactorResponseDto {
  @ApiProperty({ description: 'Clave secreta base32 para ingreso manual en la app de autenticacion' })
  secret: string;

  @ApiProperty({ description: 'URI otpauth:// compatible con Google Authenticator / Authy' })
  otpauthUrl: string;

  @ApiProperty({ description: 'Imagen QR en formato Base64 Data URL para escanear' })
  qrCodeDataUrl: string;
}

export class EnableTwoFactorDto {
  @ApiProperty({ description: 'Secreto TOTP emitido en /setup' })
  @IsString()
  @IsNotEmpty()
  secret: string;

  @ApiProperty({ description: 'Codigo de 6 digitos generado por la app de autenticacion', example: '123456' })
  @IsString()
  @IsNotEmpty()
  @Length(6, 6)
  @Matches(/^\d{6}$/, { message: 'El codigo TOTP debe contener exactamente 6 digitos' })
  code: string;
}

export class EnableTwoFactorResponseDto {
  @ApiProperty({ example: true })
  success: boolean;

  @ApiProperty({
    description: '8 codigos de respaldo de un solo uso para emergencias',
    type: [String],
    example: ['A1B2-C3D4', 'E5F6-G7H8'],
  })
  backupCodes: string[];
}

export class VerifyTwoFactorDto {
  @ApiProperty({ description: 'Token temporal firmado obtenido en POST /auth/login con 2fa_pending' })
  @IsString()
  @IsNotEmpty()
  tempToken: string;

  @ApiProperty({
    description: 'Codigo TOTP de 6 digitos o codigo de respaldo alfanumerico',
    example: '123456',
  })
  @IsString()
  @IsNotEmpty()
  code: string;
}

export class DisableTwoFactorDto {
  @ApiPropertyOptional({ description: 'Codigo TOTP actual para confirmar la desactivacion' })
  @IsOptional()
  @IsString()
  code?: string;

  @ApiPropertyOptional({ description: 'Contrasena actual del usuario para confirmar la desactivacion' })
  @IsOptional()
  @IsString()
  password?: string;
}

export class RegenerateBackupCodesDto {
  @ApiProperty({ description: 'Codigo TOTP de 6 digitos para autorizar la regeneracion de codigos de respaldo' })
  @IsString()
  @IsNotEmpty()
  @Length(6, 6)
  @Matches(/^\d{6}$/, { message: 'El codigo TOTP debe contener exactamente 6 digitos' })
  code: string;
}

export class BackupCodesResponseDto {
  @ApiProperty({
    description: 'Nuevos 8 codigos de respaldo generados (invalidan los anteriores)',
    type: [String],
  })
  backupCodes: string[];
}

export class SecuritySessionDto {
  @ApiProperty()
  id: string;

  @ApiPropertyOptional({ nullable: true })
  userAgent: string | null;

  @ApiPropertyOptional({ nullable: true })
  ipAddress: string | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  expiresAt: Date;

  @ApiProperty({ description: 'Indica si es la sesion actual del usuario' })
  isCurrent: boolean;
}
