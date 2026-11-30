import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { MessageDeliveryStatus, MessageType } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MetaCloudApiService } from './meta-cloud-api.service.js';

describe('MetaCloudApiService', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  const activeChannel = {
    id: 'ch-1',
    tenantId: 'tenant-1',
    phoneNumberId: '1447061691832359',
    wabaId: '1800651311036385',
    displayPhone: '+15551746877',
    encryptedAccessToken: 'enc:EAAT-real-token',
    templatesSyncedJson: null,
    webhookVerified: true,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const createService = (lastInboundAt: Date | null = new Date()) => {
    const repository = {
      findActiveChannelByTenant: vi.fn().mockResolvedValue(activeChannel),
      findOrCreateCustomerByPhone: vi.fn().mockResolvedValue({
        id: 'cust-1',
        phone: '+525512345678',
        fullName: 'Ana',
      }),
      findOrCreateConversation: vi.fn().mockResolvedValue({
        id: 'conv-1',
        tenantId: 'tenant-1',
        customerId: 'cust-1',
        lastInboundAt,
      }),
      touchConversationOutbound: vi.fn().mockResolvedValue(undefined),
      createMessageLog: vi.fn().mockImplementation(async (data) => ({
        id: 'msg-log-1',
        ...data,
        deliveryStatus: data.deliveryStatus ?? MessageDeliveryStatus.SENT,
      })),
    };

    const encryptionService = {
      decrypt: vi.fn((val: string) => val.replace(/^enc:/, '')),
    };

    const plansService = {
      validateFeature: vi.fn().mockResolvedValue(undefined),
    };

    const appConfig = {
      metaApiVersion: 'v21.0',
    };

    const service = new MetaCloudApiService(
      repository as never,
      encryptionService as never,
      plansService as never,
      appConfig as never,
    );

    return { service, repository, encryptionService, plansService };
  };

  it('envia plantilla, botones interactivos, texto en ventana 24h y ubicacion persistiendo MessageLog', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          messaging_product: 'whatsapp',
          messages: [{ id: 'wamid.HBgM123' }],
        }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { service, repository, encryptionService } = createService();

    const tpl = await service.sendTemplate('tenant-1', {
      to: '5512345678',
      templateName: 'confirmacion_cita',
      languageCode: 'es_MX',
      bodyParameters: ['Ana', 'Corte'],
    });
    expect(tpl.metaMessageId).toBe('wamid.HBgM123');
    expect(tpl.messageType).toBe(MessageType.TEMPLATE);
    expect(encryptionService.decrypt).toHaveBeenCalledWith(
      'enc:EAAT-real-token',
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'https://graph.facebook.com/v21.0/1447061691832359/messages',
      expect.objectContaining({ method: 'POST' }),
    );

    const interactive = await service.sendInteractiveButtons('tenant-1', {
      to: '+525512345678',
      bodyText: 'Confirmas tu cita?',
      buttons: [
        { id: 'CONFIRMAR', title: 'Confirmar' },
        { id: 'CANCELAR', title: 'Cancelar' },
      ],
    });
    expect(interactive.messageType).toBe(MessageType.INTERACTIVE);

    const text = await service.sendText('tenant-1', {
      to: '+525512345678',
      text: 'Te esperamos hoy',
    });
    expect(text.messageType).toBe(MessageType.TEXT);

    const loc = await service.sendLocation('tenant-1', {
      to: '+525512345678',
      latitude: 19.4326,
      longitude: -99.1332,
      name: 'Barberia Centro',
      address: 'Reforma 100',
    });
    expect(loc.messageType).toBe(MessageType.LOCATION);
    expect(repository.createMessageLog).toHaveBeenCalledTimes(4);
  });

  it('bloquea texto libre fuera de ventana de 24 horas', async () => {
    const expired = new Date(Date.now() - 26 * 60 * 60 * 1000);
    const { service } = createService(expired);

    await expect(
      service.sendText('tenant-1', {
        to: '+525512345678',
        text: 'Mensaje fuera de ventana',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('normaliza errores reales de Meta Graph API (190 expirado, 131047 ventana) y registra FAILED', async () => {
    const { service, repository } = createService();

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () =>
        JSON.stringify({
          error: { message: 'Session has expired', code: 190 },
        }),
    }) as unknown as typeof fetch;

    await expect(
      service.sendTemplate('tenant-1', {
        to: '+525512345678',
        templateName: 'confirmacion_cita',
      }),
    ).rejects.toThrow(UnauthorizedException);

    expect(repository.createMessageLog).toHaveBeenCalledWith(
      expect.objectContaining({
        deliveryStatus: MessageDeliveryStatus.FAILED,
        metaMessageId: null,
      }),
    );

    repository.findActiveChannelByTenant.mockResolvedValue(null);
    await expect(
      service.sendTemplate('tenant-1', {
        to: '+525512345678',
        templateName: 'confirmacion_cita',
      }),
    ).rejects.toThrow(NotFoundException);
  });
});
