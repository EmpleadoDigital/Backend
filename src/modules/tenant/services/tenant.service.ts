import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SecurityEventType, type Tenant } from '@prisma/client';
import { EncryptionService } from '../../../core/security/encryption.service.js';
import { StorageService } from '../../../core/storage/storage.service.js';
import { AuditLogService } from '../../audit-log/services/audit-log.service.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import type {
  TenantProfileResponseDto,
  UpdateTenantProfileDto,
} from '../dto/tenant.dto.js';
import { TenantRepository } from '../repositories/tenant.repository.js';
import { GoogleMapsService } from './google-maps.service.js';

@Injectable()
export class TenantService {
  constructor(
    private readonly tenantRepository: TenantRepository,
    private readonly googleMapsService: GoogleMapsService,
    private readonly encryptionService: EncryptionService,
    private readonly storageService: StorageService,
    private readonly auditLogService: AuditLogService,
  ) {}

  async getProfile(tenantId: string): Promise<TenantProfileResponseDto> {
    const tenant = await this.tenantRepository.findById(tenantId);
    if (!tenant) {
      throw new NotFoundException('Negocio no encontrado');
    }
    return this.toProfileResponse(tenant);
  }

  async updateProfile(
    user: AuthenticatedUser,
    tenantId: string,
    dto: UpdateTenantProfileDto,
    ipAddress?: string,
  ): Promise<TenantProfileResponseDto> {
    const existing = await this.tenantRepository.findById(tenantId);
    if (!existing) {
      throw new NotFoundException('Negocio no encontrado');
    }

    const updateData: Prisma.TenantUpdateInput = {};

    if (dto.name !== undefined) {
      updateData.name = dto.name.trim();
    }
    if (dto.customerLabel !== undefined) {
      updateData.customerLabel = dto.customerLabel.trim();
    }
    if (dto.resourceLabel !== undefined) {
      updateData.resourceLabel = dto.resourceLabel.trim();
    }
    if (dto.arrivalNotes !== undefined) {
      updateData.arrivalNotes = dto.arrivalNotes.trim();
    }

    const shouldVerifyMaps =
      dto.verifyWithGoogleMaps !== false &&
      Boolean(dto.address || dto.googlePlaceId);

    if (shouldVerifyMaps && this.googleMapsService.isConfigured()) {
      const resolved = await this.googleMapsService.resolveLocation({
        address: dto.address?.trim(),
        googlePlaceId: dto.googlePlaceId?.trim(),
      });
      updateData.address = resolved.address;
      updateData.googlePlaceId = resolved.googlePlaceId;
      updateData.lat = dto.lat ?? resolved.lat;
      updateData.lng = dto.lng ?? resolved.lng;
    } else {
      if (dto.address !== undefined) {
        updateData.address = dto.address.trim();
      }
      if (dto.googlePlaceId !== undefined) {
        updateData.googlePlaceId = dto.googlePlaceId.trim();
      }
      if (dto.lat !== undefined) {
        updateData.lat = dto.lat;
      }
      if (dto.lng !== undefined) {
        updateData.lng = dto.lng;
      }
    }

    if (dto.bankClabe !== undefined) {
      updateData.bankClabeEnc = this.encryptionService.encrypt(dto.bankClabe);
    }

    const updated = await this.tenantRepository.updateProfile(tenantId, updateData);

    if (dto.bankClabe !== undefined) {
      await this.auditLogService.logEvent({
        tenantId,
        userId: user.userId,
        eventType: SecurityEventType.SECRET_UPDATED,
        ipAddress: ipAddress ?? null,
        metadata: {
          field: 'bankClabeEnc',
          masked: this.encryptionService.mask(dto.bankClabe, 4, 0),
        },
      });
    }

    return this.toProfileResponse(updated);
  }

  async uploadLogo(
    tenantId: string,
    file?: Express.Multer.File,
  ): Promise<TenantProfileResponseDto> {
    const existing = await this.tenantRepository.findById(tenantId);
    if (!existing) {
      throw new NotFoundException('Negocio no encontrado');
    }

    if (!file) {
      throw new NotFoundException('Archivo de logotipo no proporcionado');
    }

    const uploaded = await this.storageService.uploadImage(
      file,
      tenantId,
      'logos',
    );
    const updated = await this.tenantRepository.updateLogoUrl(
      tenantId,
      uploaded.url,
    );
    return this.toProfileResponse(updated);
  }

  private toProfileResponse(tenant: Tenant): TenantProfileResponseDto {
    let bankClabeMasked: string | null = null;
    if (tenant.bankClabeEnc) {
      const plainClabe = this.encryptionService.decrypt(tenant.bankClabeEnc);
      bankClabeMasked = this.encryptionService.mask(plainClabe, 4, 0);
    }

    return {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      businessType: tenant.businessType,
      customerLabel: tenant.customerLabel,
      resourceLabel: tenant.resourceLabel,
      address: tenant.address,
      googlePlaceId: tenant.googlePlaceId,
      lat: tenant.lat,
      lng: tenant.lng,
      arrivalNotes: tenant.arrivalNotes,
      hasBankClabe: Boolean(tenant.bankClabeEnc),
      bankClabeMasked,
      logoUrl: tenant.logoUrl,
      onboardingCompleted: tenant.onboardingCompleted,
      isActive: tenant.isActive,
      updatedAt: tenant.updatedAt,
    };
  }
}
