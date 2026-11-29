import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { SecurityEventType, UserRole } from '@prisma/client';
import { authenticator } from 'otplib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppConfigService } from '../../../core/config/app-config.service.js';
import { EncryptionService } from '../../../core/security/encryption.service.js';
import type { AuthenticatedUser } from '../entities/authenticated-user.entity.js';
import { AuthRepository } from '../repositories/auth.repository.js';
import { TwoFactorRepository } from '../repositories/two-factor.repository.js';
import { PasswordService } from './password.service.js';
import { TokenService } from './token.service.js';
import { TwoFactorService } from './two-factor.service.js';

describe('TwoFactorService', () => {
  let service: TwoFactorService;
  let mockTwoFactorRepo: any;
  let mockAuthRepo: any;
  let mockEncryptionService: any;
  let mockPasswordService: any;
  let mockTokenService: any;
  let mockAppConfig: any;

  const mockUser: AuthenticatedUser = {
    userId: 'user-123',
    email: 'owner@empleadodigital.local',
    role: UserRole.OWNER,
    tenantId: 'tenant-123',
  };

  beforeEach(() => {
    mockTwoFactorRepo = {
      findUserWith2FaById: vi.fn(),
      enableTwoFactor: vi.fn(),
      disableTwoFactor: vi.fn(),
      replaceBackupCodes: vi.fn(),
      consumeBackupCode: vi.fn(),
      createAuditLog: vi.fn(),
      listActiveSessions: vi.fn(),
      revokeSession: vi.fn(),
      revokeAllSessions: vi.fn(),
    };

    mockAuthRepo = {
      findUserByIdWithTenant: vi.fn(),
      recordSuccessfulLogin: vi.fn(),
    };

    mockEncryptionService = {
      encrypt: vi.fn((val: string) => `enc:${val}`),
      decrypt: vi.fn((val: string) => val.replace('enc:', '')),
    };

    mockPasswordService = {
      hash: vi.fn(async (code: string) => `hash:${code}`),
      verify: vi.fn(async (hash: string, plain: string) => hash === `hash:${plain}`),
    };

    mockTokenService = {
      verifyTwoFactorTempToken: vi.fn(),
      signRefreshToken: vi.fn().mockResolvedValue({
        rawToken: 'refresh-token-xyz',
        tokenHash: 'hash-xyz',
        familyId: 'family-1',
        expiresAt: new Date(),
      }),
      signAccessToken: vi.fn().mockResolvedValue('access-token-xyz'),
    };

    mockAppConfig = {
      totpIssuer: 'Empleado Digital Test',
    };

    service = new TwoFactorService(
      mockTwoFactorRepo as TwoFactorRepository,
      mockAuthRepo as AuthRepository,
      mockEncryptionService as EncryptionService,
      mockPasswordService as PasswordService,
      mockTokenService as TokenService,
      mockAppConfig as AppConfigService,
    );
  });

  describe('setup', () => {
    it('generates secret, otpauth URL and base64 QR code', async () => {
      mockAuthRepo.findUserByIdWithTenant.mockResolvedValue({
        id: mockUser.userId,
        email: mockUser.email,
      });

      const result = await service.setup(mockUser);

      expect(result.secret).toBeDefined();
      expect(result.otpauthUrl).toContain('otpauth://totp/');
      expect(result.otpauthUrl).toContain('Empleado%20Digital%20Test');
      expect(result.qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);
    });
  });

  describe('enable', () => {
    it('enables 2FA when TOTP code is valid and returns 8 backup codes', async () => {
      const secret = authenticator.generateSecret();
      const validCode = authenticator.generate(secret);

      const result = await service.enable(mockUser, { secret, code: validCode });

      expect(result.success).toBe(true);
      expect(result.backupCodes).toHaveLength(8);
      expect(mockEncryptionService.encrypt).toHaveBeenCalledWith(secret);
      expect(mockTwoFactorRepo.enableTwoFactor).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: mockUser.userId,
          tenantId: mockUser.tenantId,
          twoFactorSecretEnc: `enc:${secret}`,
          backupCodeHashes: expect.any(Array),
        }),
      );
    });

    it('throws BadRequestException when TOTP code is invalid', async () => {
      const secret = authenticator.generateSecret();
      await expect(
        service.enable(mockUser, { secret, code: '000000' }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('verify', () => {
    it('authenticates user with valid TOTP code during 2fa_pending', async () => {
      const secret = authenticator.generateSecret();
      const code = authenticator.generate(secret);

      mockTokenService.verifyTwoFactorTempToken.mockResolvedValue({
        sub: mockUser.userId,
        type: '2fa_pending',
      });

      mockTwoFactorRepo.findUserWith2FaById.mockResolvedValue({
        id: mockUser.userId,
        email: mockUser.email,
        role: mockUser.role,
        tenantId: mockUser.tenantId,
        isActive: true,
        twoFactorEnabled: true,
        twoFactorSecretEnc: `enc:${secret}`,
        backupCodes: [],
      });

      mockAuthRepo.findUserByIdWithTenant.mockResolvedValue({
        id: mockUser.userId,
        email: mockUser.email,
        role: mockUser.role,
        tenantId: mockUser.tenantId,
        isActive: true,
        twoFactorEnabled: true,
      });

      const result = await service.verify({
        tempToken: 'valid-temp-token',
        code,
      });

      expect(result.status).toBe('authenticated');
      expect(result.accessToken).toBe('access-token-xyz');
      expect(result.refreshToken).toBe('refresh-token-xyz');
      expect(mockAuthRepo.recordSuccessfulLogin).toHaveBeenCalled();
    });

    it('authenticates user and consumes backup code when backup code is used', async () => {
      const secret = authenticator.generateSecret();
      const backupCodePlain = 'A1B2-C3D4';

      mockTokenService.verifyTwoFactorTempToken.mockResolvedValue({
        sub: mockUser.userId,
        type: '2fa_pending',
      });

      mockTwoFactorRepo.findUserWith2FaById.mockResolvedValue({
        id: mockUser.userId,
        email: mockUser.email,
        role: mockUser.role,
        tenantId: mockUser.tenantId,
        isActive: true,
        twoFactorEnabled: true,
        twoFactorSecretEnc: `enc:${secret}`,
        backupCodes: [
          { id: 'bc-1', codeHash: `hash:${backupCodePlain}`, usedAt: null },
        ],
      });

      mockAuthRepo.findUserByIdWithTenant.mockResolvedValue({
        id: mockUser.userId,
        email: mockUser.email,
        role: mockUser.role,
        tenantId: mockUser.tenantId,
        isActive: true,
        twoFactorEnabled: true,
      });

      const result = await service.verify({
        tempToken: 'valid-temp-token',
        code: backupCodePlain,
      });

      expect(result.status).toBe('authenticated');
      expect(mockTwoFactorRepo.consumeBackupCode).toHaveBeenCalledWith('bc-1');
    });

    it('throws UnauthorizedException and logs audit event when code is invalid', async () => {
      const secret = authenticator.generateSecret();

      mockTokenService.verifyTwoFactorTempToken.mockResolvedValue({
        sub: mockUser.userId,
        type: '2fa_pending',
      });

      mockTwoFactorRepo.findUserWith2FaById.mockResolvedValue({
        id: mockUser.userId,
        email: mockUser.email,
        role: mockUser.role,
        tenantId: mockUser.tenantId,
        isActive: true,
        twoFactorEnabled: true,
        twoFactorSecretEnc: `enc:${secret}`,
        backupCodes: [],
      });

      await expect(
        service.verify({ tempToken: 'valid-temp-token', code: '000000' }),
      ).rejects.toThrow(UnauthorizedException);

      expect(mockTwoFactorRepo.createAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: SecurityEventType.TWO_FACTOR_FAILED,
        }),
      );
    });
  });

  describe('disable', () => {
    it('disables 2FA when valid password is provided', async () => {
      mockAuthRepo.findUserByIdWithTenant.mockResolvedValue({
        id: mockUser.userId,
        passwordHash: 'hash:MyPassword123!',
        twoFactorEnabled: true,
        twoFactorSecretEnc: 'enc:secret',
      });

      const result = await service.disable(mockUser, {
        password: 'MyPassword123!',
      });

      expect(result.success).toBe(true);
      expect(mockTwoFactorRepo.disableTwoFactor).toHaveBeenCalledWith(
        expect.objectContaining({ userId: mockUser.userId }),
      );
    });
  });

  describe('regenerateBackupCodes', () => {
    it('generates 8 new backup codes when TOTP code is valid', async () => {
      const secret = authenticator.generateSecret();
      const code = authenticator.generate(secret);

      mockAuthRepo.findUserByIdWithTenant.mockResolvedValue({
        id: mockUser.userId,
        twoFactorEnabled: true,
        twoFactorSecretEnc: `enc:${secret}`,
      });

      const result = await service.regenerateBackupCodes(mockUser, { code });

      expect(result.backupCodes).toHaveLength(8);
      expect(mockTwoFactorRepo.replaceBackupCodes).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: mockUser.userId,
          backupCodeHashes: expect.any(Array),
        }),
      );
    });
  });

  describe('sessions', () => {
    it('lists active sessions', async () => {
      mockTwoFactorRepo.listActiveSessions.mockResolvedValue([
        {
          id: 'session-1',
          userAgent: 'Mozilla/5.0',
          ipAddress: '127.0.0.1',
          createdAt: new Date(),
          expiresAt: new Date(),
        },
      ]);

      const sessions = await service.listSessions(mockUser);
      expect(sessions).toHaveLength(1);
      expect(sessions[0].id).toBe('session-1');
    });

    it('revokes session', async () => {
      mockTwoFactorRepo.revokeSession.mockResolvedValue(1);

      const result = await service.revokeSession(mockUser, 'session-1');
      expect(result.success).toBe(true);
      expect(result.revokedCount).toBe(1);
    });
  });
});
