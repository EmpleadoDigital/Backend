import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { SecurityEventType } from '@prisma/client';
import crypto from 'node:crypto';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import { AppConfigService } from '../../../core/config/app-config.service.js';
import { EncryptionService } from '../../../core/security/encryption.service.js';
import type {
  AuthTokensResponseDto,
  AuthUserDto,
} from '../dto/auth-response.dto.js';
import type {
  BackupCodesResponseDto,
  DisableTwoFactorDto,
  EnableTwoFactorDto,
  EnableTwoFactorResponseDto,
  RegenerateBackupCodesDto,
  SecuritySessionDto,
  SetupTwoFactorResponseDto,
  VerifyTwoFactorDto,
} from '../dto/two-factor.dto.js';
import type { AuthenticatedUser } from '../entities/authenticated-user.entity.js';
import { AuthRepository } from '../repositories/auth.repository.js';
import { TwoFactorRepository } from '../repositories/two-factor.repository.js';
import { PasswordService } from './password.service.js';
import { ACCESS_TOKEN_TTL_SECONDS, TokenService } from './token.service.js';

// Configure RFC 6238 standard: 30s step with +/- 1 step window tolerance
authenticator.options = { window: 1 };

const BACKUP_CODES_COUNT = 8;

@Injectable()
export class TwoFactorService {
  constructor(
    private readonly twoFactorRepository: TwoFactorRepository,
    private readonly authRepository: AuthRepository,
    private readonly encryptionService: EncryptionService,
    private readonly passwordService: PasswordService,
    private readonly tokenService: TokenService,
    private readonly appConfig: AppConfigService,
  ) {}

  async setup(user: AuthenticatedUser): Promise<SetupTwoFactorResponseDto> {
    const dbUser = await this.authRepository.findUserByIdWithTenant(user.userId);
    if (!dbUser) {
      throw new NotFoundException('Usuario no encontrado');
    }

    const secret = authenticator.generateSecret();
    const issuer = this.appConfig.totpIssuer || 'Empleado Digital';
    const otpauthUrl = authenticator.keyuri(dbUser.email, issuer, secret);
    const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl);

    return {
      secret,
      otpauthUrl,
      qrCodeDataUrl,
    };
  }

  async enable(
    user: AuthenticatedUser,
    dto: EnableTwoFactorDto,
    meta: { ipAddress?: string } = {},
  ): Promise<EnableTwoFactorResponseDto> {
    const isValid = authenticator.check(dto.code, dto.secret);
    if (!isValid) {
      throw new BadRequestException('Codigo TOTP invalido o expirado');
    }

    const encryptedSecret = this.encryptionService.encrypt(dto.secret);
    const plainBackupCodes = this.generateBackupCodes(BACKUP_CODES_COUNT);

    const hashedCodes = await Promise.all(
      plainBackupCodes.map((code) => this.passwordService.hash(code)),
    );

    await this.twoFactorRepository.enableTwoFactor({
      userId: user.userId,
      tenantId: user.tenantId,
      twoFactorSecretEnc: encryptedSecret,
      backupCodeHashes: hashedCodes,
      ipAddress: meta.ipAddress,
    });

    return {
      success: true,
      backupCodes: plainBackupCodes,
    };
  }

  async verify(
    dto: VerifyTwoFactorDto,
    meta: { ipAddress?: string; userAgent?: string } = {},
  ): Promise<AuthTokensResponseDto> {
    const payload = await this.tokenService.verifyTwoFactorTempToken(
      dto.tempToken,
    );
    const user = await this.twoFactorRepository.findUserWith2FaById(payload.sub);

    if (
      !user ||
      !user.isActive ||
      !user.twoFactorEnabled ||
      !user.twoFactorSecretEnc
    ) {
      throw new UnauthorizedException('Configuracion 2FA no valida o usuario inactivo');
    }

    const plainSecret = this.encryptionService.decrypt(user.twoFactorSecretEnc);
    const normalizedCode = dto.code.trim();

    // 1. Verify TOTP 6-digit code
    const isTotpValid =
      /^\d{6}$/.test(normalizedCode) &&
      authenticator.check(normalizedCode, plainSecret);

    let verifiedByBackupCode = false;

    if (!isTotpValid) {
      // 2. Check unused backup codes
      for (const backupCode of user.backupCodes) {
        const matches = await this.passwordService.verify(
          backupCode.codeHash,
          normalizedCode.toUpperCase(),
        );
        if (matches) {
          await this.twoFactorRepository.consumeBackupCode(backupCode.id);
          verifiedByBackupCode = true;
          break;
        }
      }
    }

    if (!isTotpValid && !verifiedByBackupCode) {
      await this.twoFactorRepository.createAuditLog({
        tenantId: user.tenantId,
        userId: user.id,
        eventType: SecurityEventType.TWO_FACTOR_FAILED,
        ipAddress: meta.ipAddress,
        metadata: { reason: 'invalid_totp_or_backup_code' },
      });
      throw new UnauthorizedException('Codigo 2FA invalido o ya utilizado');
    }

    // Login successful
    const signedRefresh = await this.tokenService.signRefreshToken(user.id);
    await this.authRepository.recordSuccessfulLogin({
      userId: user.id,
      tenantId: user.tenantId,
      refreshTokenHash: signedRefresh.tokenHash,
      refreshTokenFamilyId: signedRefresh.familyId,
      refreshTokenExpiresAt: signedRefresh.expiresAt,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const accessToken = await this.tokenService.signAccessToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      tenantId: user.tenantId,
      twoFactorVerified: true,
    });

    const fullUser = await this.authRepository.findUserByIdWithTenant(user.id);

    return {
      status: 'authenticated',
      accessToken,
      refreshToken: signedRefresh.rawToken,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      user: this.toAuthUserDto(fullUser ?? user),
    };
  }

  async disable(
    user: AuthenticatedUser,
    dto: DisableTwoFactorDto,
    meta: { ipAddress?: string } = {},
  ): Promise<{ success: boolean }> {
    const dbUser = await this.authRepository.findUserByIdWithTenant(user.userId);
    if (!dbUser || !dbUser.twoFactorEnabled || !dbUser.twoFactorSecretEnc) {
      throw new BadRequestException('La autenticacion de dos factores no esta activada');
    }

    let isAuthorized = false;

    if (dto.password) {
      isAuthorized = await this.passwordService.verify(
        dbUser.passwordHash,
        dto.password,
      );
    } else if (dto.code) {
      const plainSecret = this.encryptionService.decrypt(
        dbUser.twoFactorSecretEnc,
      );
      isAuthorized = authenticator.check(dto.code.trim(), plainSecret);
    }

    if (!isAuthorized) {
      throw new UnauthorizedException('Contrasena o codigo TOTP incorrecto');
    }

    await this.twoFactorRepository.disableTwoFactor({
      userId: user.userId,
      tenantId: user.tenantId,
      ipAddress: meta.ipAddress,
    });

    return { success: true };
  }

  async regenerateBackupCodes(
    user: AuthenticatedUser,
    dto: RegenerateBackupCodesDto,
    meta: { ipAddress?: string } = {},
  ): Promise<BackupCodesResponseDto> {
    const dbUser = await this.authRepository.findUserByIdWithTenant(user.userId);
    if (!dbUser || !dbUser.twoFactorEnabled || !dbUser.twoFactorSecretEnc) {
      throw new BadRequestException('La autenticacion de dos factores no esta activada');
    }

    const plainSecret = this.encryptionService.decrypt(
      dbUser.twoFactorSecretEnc,
    );
    const isValid = authenticator.check(dto.code.trim(), plainSecret);
    if (!isValid) {
      throw new UnauthorizedException('Codigo TOTP invalido');
    }

    const plainBackupCodes = this.generateBackupCodes(BACKUP_CODES_COUNT);
    const hashedCodes = await Promise.all(
      plainBackupCodes.map((code) => this.passwordService.hash(code)),
    );

    await this.twoFactorRepository.replaceBackupCodes({
      userId: user.userId,
      tenantId: user.tenantId,
      backupCodeHashes: hashedCodes,
      ipAddress: meta.ipAddress,
    });

    return { backupCodes: plainBackupCodes };
  }

  async listSessions(user: AuthenticatedUser): Promise<SecuritySessionDto[]> {
    const sessions = await this.twoFactorRepository.listActiveSessions(
      user.userId,
    );
    return sessions.map((s) => ({
      id: s.id,
      userAgent: s.userAgent,
      ipAddress: s.ipAddress,
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
      isCurrent: false, // will be computed in controller or frontend
    }));
  }

  async revokeSession(
    user: AuthenticatedUser,
    sessionId: string,
  ): Promise<{ success: boolean; revokedCount: number }> {
    const count = await this.twoFactorRepository.revokeSession(
      user.userId,
      sessionId,
    );
    return { success: count > 0, revokedCount: count };
  }

  async revokeAllSessions(
    user: AuthenticatedUser,
  ): Promise<{ success: boolean; revokedCount: number }> {
    const count = await this.twoFactorRepository.revokeAllSessions(user.userId);
    return { success: true, revokedCount: count };
  }

  private generateBackupCodes(count: number): string[] {
    const codes: string[] = [];
    for (let i = 0; i < count; i++) {
      const part1 = crypto.randomBytes(2).toString('hex').toUpperCase();
      const part2 = crypto.randomBytes(2).toString('hex').toUpperCase();
      codes.push(`${part1}-${part2}`);
    }
    return codes;
  }

  private toAuthUserDto(user: any): AuthUserDto {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone ?? null,
      role: user.role,
      tenantId: user.tenantId ?? null,
      twoFactorEnabled: user.twoFactorEnabled,
      requiresTwoFactorSetup:
        (user.role === 'OWNER' || user.role === 'SUPER_ADMIN') &&
        !user.twoFactorEnabled,
      tenant: user.tenant
        ? {
            id: user.tenant.id,
            name: user.tenant.name,
            slug: user.tenant.slug,
            businessType: user.tenant.businessType,
            customerLabel: user.tenant.customerLabel,
            resourceLabel: user.tenant.resourceLabel,
            onboardingCompleted: user.tenant.onboardingCompleted,
            planCode: user.tenant.subscription?.plan?.code ?? 'FREE',
          }
        : null,
    };
  }
}
