import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, SecurityEventType, type WhatsAppChannel } from '@prisma/client';
import { EncryptionService } from '../../../core/security/encryption.service.js';
import { AuditLogService } from '../../audit-log/services/audit-log.service.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import type { SendMessageResultDto } from '../dto/whatsapp.dto.js';
import type {
  SyncTemplatesResponseDto,
  TestSendWhatsAppDto,
  UpsertWhatsAppChannelDto,
  WhatsAppChannelResponseDto,
} from '../dto/whatsapp-channel.dto.js';
import { WhatsAppRepository } from '../repositories/whatsapp.repository.js';
import { MetaCloudApiService } from './meta-cloud-api.service.js';

const KEY_TEMPLATE_NAMES = [
  'confirmacion_cita',
  'recordatorio_pago',
  'promocion_espacio_libre',
] as const;

@Injectable()
export class WhatsAppChannelService {
  constructor(
    private readonly repository: WhatsAppRepository,
    private readonly metaCloudApiService: MetaCloudApiService,
    private readonly encryptionService: EncryptionService,
    private readonly auditLogService: AuditLogService,
  ) {}

  async getChannel(tenantId: string): Promise<WhatsAppChannelResponseDto> {
    const channel = await this.repository.findChannelByTenant(tenantId);
    if (!channel) {
      throw new NotFoundException(
        'Canal de WhatsApp Business no configurado para este negocio',
      );
    }
    return this.mapChannel(channel);
  }

  async upsertChannel(
    user: AuthenticatedUser,
    tenantId: string,
    dto: UpsertWhatsAppChannelDto,
    ipAddress?: string,
  ): Promise<WhatsAppChannelResponseDto> {
    const phoneNumberId = dto.phoneNumberId.trim();
    const wabaId = dto.wabaId.trim();

    const conflicting =
      await this.repository.findChannelByPhoneNumberId(phoneNumberId);
    if (conflicting && conflicting.tenantId !== tenantId) {
      throw new ConflictException(
        'Este phoneNumberId ya esta registrado en otro negocio',
      );
    }

    const metadata = await this.metaCloudApiService.verifyPhoneNumberCredentials(
      phoneNumberId,
      dto.accessToken.trim(),
    );

    const displayPhone =
      dto.displayPhone?.trim() || metadata.displayPhoneNumber || phoneNumberId;

    const encryptedAccessToken = this.encryptionService.encrypt(
      dto.accessToken.trim(),
    );

    const saved = await this.repository.upsertChannel({
      tenantId,
      phoneNumberId,
      wabaId,
      displayPhone,
      encryptedAccessToken,
      isActive: dto.isActive ?? true,
    });

    await this.auditLogService.logEvent({
      tenantId,
      userId: user.userId,
      eventType: SecurityEventType.SECRET_UPDATED,
      ipAddress: ipAddress ?? null,
      metadata: {
        provider: 'meta_whatsapp',
        phoneNumberId,
        wabaId,
        verifiedName: metadata.verifiedName,
      },
    });

    return this.mapChannel(saved);
  }

  async syncTemplates(tenantId: string): Promise<SyncTemplatesResponseDto> {
    const channel = await this.repository.findChannelByTenant(tenantId);
    if (!channel) {
      throw new NotFoundException(
        'Configura primero el canal de WhatsApp Business antes de sincronizar plantillas',
      );
    }

    const accessToken = this.encryptionService.decrypt(
      channel.encryptedAccessToken,
    );
    const templates = await this.metaCloudApiService.fetchMessageTemplates(
      channel.wabaId,
      accessToken,
    );

    const keyTemplates: Record<string, string> = {};
    for (const keyName of KEY_TEMPLATE_NAMES) {
      const match = templates.find((t) => t.name === keyName);
      keyTemplates[keyName] = match?.status ?? 'MISSING';
    }

    const syncedAt = new Date().toISOString();
    const payload = {
      syncedAt,
      keyTemplates,
      templates,
    };

    await this.repository.updateSyncedTemplates(
      tenantId,
      payload as unknown as Prisma.InputJsonValue,
    );

    return {
      totalSynced: templates.length,
      syncedAt,
      keyTemplates,
      templates,
    };
  }

  async sendTestMessage(
    tenantId: string,
    dto: TestSendWhatsAppDto,
  ): Promise<SendMessageResultDto> {
    return this.metaCloudApiService.sendTemplate(tenantId, {
      to: dto.to,
      templateName: dto.templateName?.trim() || 'hello_world',
      languageCode: dto.languageCode?.trim() || 'en_US',
      bodyParameters: dto.bodyParameters,
    });
  }

  private mapChannel(channel: WhatsAppChannel): WhatsAppChannelResponseDto {
    return {
      id: channel.id,
      tenantId: channel.tenantId,
      phoneNumberId: channel.phoneNumberId,
      wabaId: channel.wabaId,
      displayPhone: channel.displayPhone,
      hasAccessToken: Boolean(channel.encryptedAccessToken),
      webhookVerified: channel.webhookVerified,
      isActive: channel.isActive,
      templatesSynced:
        (channel.templatesSyncedJson as Record<string, unknown> | null) ?? null,
      createdAt: channel.createdAt,
      updatedAt: channel.updatedAt,
    };
  }
}
