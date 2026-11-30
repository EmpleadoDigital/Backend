import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentUser } from '../../../core/decorators/current-user.decorator.js';
import { Public } from '../../../core/decorators/public.decorator.js';
import { AuthTokensResponseDto } from '../dto/auth-response.dto.js';
import {
  BackupCodesResponseDto,
  DisableTwoFactorDto,
  EnableTwoFactorDto,
  EnableTwoFactorResponseDto,
  RegenerateBackupCodesDto,
  SetupTwoFactorResponseDto,
  VerifyTwoFactorDto,
} from '../dto/two-factor.dto.js';
import type { AuthenticatedUser } from '../entities/authenticated-user.entity.js';
import { TwoFactorService } from '../services/two-factor.service.js';

@ApiTags('Auth 2FA')
@Controller('auth/2fa')
export class TwoFactorController {
  constructor(private readonly twoFactorService: TwoFactorService) {}

  @Post('setup')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('access-token')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Genera secreto TOTP RFC 6238, URL otpauth:// y codigo QR base64',
  })
  @ApiOkResponse({ type: SetupTwoFactorResponseDto })
  @ApiUnauthorizedResponse({ description: 'No autenticado' })
  setup(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SetupTwoFactorResponseDto> {
    return this.twoFactorService.setup(user);
  }

  @Post('enable')
  @ApiBearerAuth('access-token')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary:
      'Valida codigo inicial, cifra secreto con AES-256-GCM y emite 8 codigos de respaldo',
  })
  @ApiCreatedResponse({ type: EnableTwoFactorResponseDto })
  @ApiBadRequestResponse({ description: 'Codigo TOTP invalido o expirado' })
  enable(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: EnableTwoFactorDto,
    @Req() request: Request,
  ): Promise<EnableTwoFactorResponseDto> {
    return this.twoFactorService.enable(user, dto, {
      ipAddress: request.ip,
    });
  }

  @Public()
  @Post('verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({
    summary:
      'Valida tempToken de login con codigo TOTP de 6 digitos o codigo de respaldo',
  })
  @ApiOkResponse({ type: AuthTokensResponseDto })
  @ApiUnauthorizedResponse({ description: 'Codigo o tempToken invalido' })
  verify(
    @Body() dto: VerifyTwoFactorDto,
    @Req() request: Request,
  ): Promise<AuthTokensResponseDto> {
    return this.twoFactorService.verify(dto, {
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'] as string | undefined,
    });
  }

  @Post('disable')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('access-token')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary:
      'Desactiva 2FA del usuario tras verificar contrasena o codigo TOTP',
  })
  @ApiOkResponse({ description: '2FA desactivado con exito' })
  disable(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DisableTwoFactorDto,
    @Req() request: Request,
  ): Promise<{ success: boolean }> {
    return this.twoFactorService.disable(user, dto, {
      ipAddress: request.ip,
    });
  }

  @Post('backup-codes')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('access-token')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary:
      'Regenera 8 nuevos codigos de respaldo tras validar el codigo TOTP',
  })
  @ApiOkResponse({ type: BackupCodesResponseDto })
  regenerateBackupCodes(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RegenerateBackupCodesDto,
    @Req() request: Request,
  ): Promise<BackupCodesResponseDto> {
    return this.twoFactorService.regenerateBackupCodes(user, dto, {
      ipAddress: request.ip,
    });
  }
}
