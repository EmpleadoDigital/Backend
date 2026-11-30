import { ConflictException, NotFoundException } from '@nestjs/common';
import { SecurityEventType, UserRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import { WhatsAppChannelService } from './whatsapp-channel.service.js';

describe('WhatsAppChannelService', () => {
  const ownerUser: AuthenticatedUser = {
    userId: 'user-owner',
    email: 'owner@barber.mx',
    role: UserRole.OWNER,
    tenantId: 'tenant-1',
  };

  const savedChannel = {
    id: 'ch-1',
    tenantId: 'tenant-1',
    phoneNumberId: '1447061691832359',
    wabaId: '1800651311036385',
    displayPhone: '+1 555-174-6877',
    encryptedAccessToken: 'enc:secret-token',
    templatesSyncedJson: null,
    webhookVerified: false,
    isActive: true,
    createdAt: new Date('2026-11-29T10:00:00Z'),
    updatedAt: new Date('2026-11-29T10:00:00Z'),
  };

  const createService = () => {
    const repository = {
      findChannelByTenant: vi.fn().mockResolvedValue(savedChannel),
      findChannelByPhoneNumberId: vi.fn().mockResolvedValue(null),
      upsertChannel: vi.fn().mockResolvedValue(savedChannel),
      updateSyncedTemplates: vi.fn().mockResolvedValue(savedChannel),
    };

    const metaCloudApiService = {
      verifyPhoneNumberCredentials: vi.fn().mockResolvedValue({
        id: '1447061691832359',
        displayPhoneNumber: '+1 555-174-6877',
        verifiedName: 'Empleado Digital Demo',
        qualityRating: 'GREEN',
      }),
      fetchMessageTemplates: vi.fn().mockResolvedValue([
        {
          id: 'tpl-1',
          name: 'confirmacion_cita',
          language: 'es_MX',
          category: 'UTILITY',
          status: 'APPROVED',
        },
        {
          id: 'tpl-2',
          name: 'recordatorio_pago',
          language: 'es_MX',
          category: 'UTILITY',
          status: 'PENDING',
        },
      ]),
      sendTemplate: vi.fn().mockResolvedValue({
        messageLogId: 'msg-1',
        conversationId: 'conv-1',
        metaMessageId: 'wamid.test',
        messageType: 'TEMPLATE',
        deliveryStatus: 'SENT',
        recipientE164: '+524281073036',
      }),
    };

    const encryptionService = {
      encrypt: vi.fn((val: string) => `enc:${val}`),
      decrypt: vi.fn((val: string) => val.replace(/^enc:/, '')),
    };

    const auditLogService = {
      logEvent: vi.fn().mockResolvedValue(undefined),
    };

    const service = new WhatsAppChannelService(
      repository as never,
      metaCloudApiService as never,
      encryptionService as never,
      auditLogService as never,
    );

    return {
      service,
      repository,
      metaCloudApiService,
      encryptionService,
      auditLogService,
    };
  };

  it('verifica phoneNumberId contra Meta, cifra token con AES y oculta el secreto en respuesta', async () => {
    const {
      service,
      repository,
      metaCloudApiService,
      encryptionService,
      auditLogService,
    } = createService();

    const res = await service.upsertChannel(
      ownerUser,
      'tenant-1',
      {
        phoneNumberId: '1447061691832359',
        wabaId: '1800651311036385',
        accessToken: 'EAAT-plain-token-123456',
      },
      '127.0.0.1',
    );

    expect(
      metaCloudApiService.verifyPhoneNumberCredentials,
    ).toHaveBeenCalledWith('1447061691832359', 'EAAT-plain-token-123456');
    expect(encryptionService.encrypt).toHaveBeenCalledWith(
      'EAAT-plain-token-123456',
    );
    expect(repository.upsertChannel).toHaveBeenCalledWith(
      expect.objectContaining({
        encryptedAccessToken: 'enc:EAAT-plain-token-123456',
      }),
    );
    expect(auditLogService.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: SecurityEventType.SECRET_UPDATED,
      }),
    );
    expect(res.hasAccessToken).toBe(true);
    expect(JSON.stringify(res)).not.toContain('EAAT-plain-token');
    expect(JSON.stringify(res)).not.toContain('encryptedAccessToken');
  });

  it('rechaza con ConflictException si phoneNumberId pertenece a otro tenant', async () => {
    const { service, repository } = createService();
    repository.findChannelByPhoneNumberId.mockResolvedValue({
      ...savedChannel,
      tenantId: 'other-tenant',
    });

    await expect(
      service.upsertChannel(ownerUser, 'tenant-1', {
        phoneNumberId: '1447061691832359',
        wabaId: '1800651311036385',
        accessToken: 'EAAT-plain-token-123456',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('sincroniza plantillas desde WABA y ejecuta test-send', async () => {
    const { service, repository, metaCloudApiService } = createService();

    const synced = await service.syncTemplates('tenant-1');
    expect(synced.totalSynced).toBe(2);
    expect(synced.keyTemplates).toEqual({
      confirmacion_cita: 'APPROVED',
      recordatorio_pago: 'PENDING',
      promocion_espacio_libre: 'MISSING',
    });
    expect(repository.updateSyncedTemplates).toHaveBeenCalled();

    const sent = await service.sendTestMessage('tenant-1', {
      to: '+524281073036',
    });
    expect(sent.metaMessageId).toBe('wamid.test');
    expect(metaCloudApiService.sendTemplate).toHaveBeenCalledWith('tenant-1', {
      to: '+524281073036',
      templateName: 'hello_world',
      languageCode: 'en_US',
      bodyParameters: undefined,
    });

    repository.findChannelByTenant.mockResolvedValue(null);
    await expect(service.getChannel('tenant-1')).rejects.toThrow(
      NotFoundException,
    );
  });
});
