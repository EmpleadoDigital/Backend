import { BusinessType, SecurityEventType, UserRole } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EncryptionService } from '../../../core/security/encryption.service.js';
import type { StorageService } from '../../../core/storage/storage.service.js';
import type { AuditLogService } from '../../audit-log/services/audit-log.service.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import type { TenantRepository } from '../repositories/tenant.repository.js';
import type { GoogleMapsService } from './google-maps.service.js';
import { TenantService } from './tenant.service.js';

describe('TenantService', () => {
  const ownerUser: AuthenticatedUser = {
    userId: 'usr_1',
    email: 'owner@demo.local',
    role: UserRole.OWNER,
    tenantId: 'ten_1',
  };

  let repo: {
    findById: ReturnType<typeof vi.fn>;
    updateProfile: ReturnType<typeof vi.fn>;
    updateLogoUrl: ReturnType<typeof vi.fn>;
  };
  let googleMaps: {
    isConfigured: ReturnType<typeof vi.fn>;
    resolveLocation: ReturnType<typeof vi.fn>;
  };
  let encryption: {
    encrypt: ReturnType<typeof vi.fn>;
    decrypt: ReturnType<typeof vi.fn>;
    mask: ReturnType<typeof vi.fn>;
  };
  let storage: { uploadImage: ReturnType<typeof vi.fn> };
  let auditLog: { logEvent: ReturnType<typeof vi.fn> };
  let service: TenantService;

  beforeEach(() => {
    repo = {
      findById: vi.fn(),
      updateProfile: vi.fn(),
      updateLogoUrl: vi.fn(),
    };
    googleMaps = {
      isConfigured: vi.fn().mockReturnValue(true),
      resolveLocation: vi.fn(),
    };
    encryption = {
      encrypt: vi.fn().mockReturnValue('iv:tag:cipher'),
      decrypt: vi.fn().mockReturnValue('012180001234567890'),
      mask: vi.fn().mockReturnValue('••••••••••••••7890'),
    };
    storage = { uploadImage: vi.fn() };
    auditLog = { logEvent: vi.fn().mockResolvedValue(undefined) };

    service = new TenantService(
      repo as unknown as TenantRepository,
      googleMaps as unknown as GoogleMapsService,
      encryption as unknown as EncryptionService,
      storage as unknown as StorageService,
      auditLog as unknown as AuditLogService,
    );
  });

  it('encrypts bankClabe, normalizes location with Google Maps, audits SECRET_UPDATED and returns masked CLABE', async () => {
    repo.findById.mockResolvedValue({ id: 'ten_1', bankClabeEnc: null });
    googleMaps.resolveLocation.mockResolvedValue({
      address: 'Av. Reforma 222, CDMX',
      googlePlaceId: 'ChIJ_123',
      lat: 19.4285,
      lng: -99.1636,
    });
    repo.updateProfile.mockResolvedValue({
      id: 'ten_1',
      name: 'Barberia Central',
      slug: 'barberia-central',
      businessType: BusinessType.BARBERSHOP,
      customerLabel: 'Cliente',
      resourceLabel: 'Barbero',
      address: 'Av. Reforma 222, CDMX',
      googlePlaceId: 'ChIJ_123',
      lat: 19.4285,
      lng: -99.1636,
      arrivalNotes: 'Puerta negra',
      bankClabeEnc: 'iv:tag:cipher',
      logoUrl: null,
      onboardingCompleted: true,
      isActive: true,
      updatedAt: new Date(),
    });

    const result = await service.updateProfile(
      ownerUser,
      'ten_1',
      {
        address: 'Reforma 222',
        arrivalNotes: 'Puerta negra',
        bankClabe: '012180001234567890',
      },
      '127.0.0.1',
    );

    expect(encryption.encrypt).toHaveBeenCalledWith('012180001234567890');
    expect(auditLog.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'ten_1',
        userId: 'usr_1',
        eventType: SecurityEventType.SECRET_UPDATED,
      }),
    );
    expect(result.hasBankClabe).toBe(true);
    expect(result.bankClabeMasked).toBe('••••••••••••••7890');
    expect((result as unknown as Record<string, unknown>).bankClabeEnc).toBeUndefined();
  });

  it('uploads logo via StorageService and updates logoUrl', async () => {
    repo.findById.mockResolvedValue({ id: 'ten_1', bankClabeEnc: null });
    storage.uploadImage.mockResolvedValue({
      url: 'http://localhost:3000/api/storage/files/ten_1/logos/logo.png',
    });
    repo.updateLogoUrl.mockResolvedValue({
      id: 'ten_1',
      name: 'Barberia Central',
      slug: 'barberia-central',
      businessType: BusinessType.BARBERSHOP,
      customerLabel: 'Cliente',
      resourceLabel: 'Barbero',
      address: null,
      googlePlaceId: null,
      lat: null,
      lng: null,
      arrivalNotes: null,
      bankClabeEnc: null,
      logoUrl: 'http://localhost:3000/api/storage/files/ten_1/logos/logo.png',
      onboardingCompleted: true,
      isActive: true,
      updatedAt: new Date(),
    });

    const fakeFile = {
      originalname: 'logo.png',
      mimetype: 'image/png',
      size: 100,
      buffer: Buffer.from('png'),
    } as Express.Multer.File;

    const result = await service.uploadLogo('ten_1', fakeFile);

    expect(storage.uploadImage).toHaveBeenCalledWith(fakeFile, 'ten_1', 'logos');
    expect(result.logoUrl).toContain('/logos/logo.png');
  });
});
