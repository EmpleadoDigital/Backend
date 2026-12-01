import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { UserRole } from '@prisma/client';
import crypto from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import { EncryptionService } from '../src/core/security/encryption.service.js';
import { TokenService } from '../src/modules/auth/services/token.service.js';

describe('Security, Encryption, Multi-Tenancy, Webhooks & Plan Contracts (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let encryptionService: EncryptionService;
  let tokenService: TokenService;

  const uniqueSuffix = Date.now();
  const password = 'Password123!';
  let tenantAId: string | null = null;
  let tenantBId: string | null = null;
  let tokenA = '';
  let tokenB = '';
  let customerAId = '';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication({ rawBody: true });
    configureApp(app);
    await app.init();

    prisma = app.get(PrismaService);
    encryptionService = app.get(EncryptionService);
    tokenService = app.get(TokenService);

    const regA = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `Tenant Sec A ${uniqueSuffix}`,
        fullName: 'Owner Sec A',
        email: `e2e-sec-a-${uniqueSuffix}@test.local`,
        password,
      })
      .expect(201);

    tokenA = regA.body.accessToken as string;
    tenantAId = regA.body.user.tenantId as string;

    const regB = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `Tenant Sec B ${uniqueSuffix}`,
        fullName: 'Owner Sec B',
        email: `e2e-sec-b-${uniqueSuffix}@test.local`,
        password,
      })
      .expect(201);

    tokenB = regB.body.accessToken as string;
    tenantBId = regB.body.user.tenantId as string;
  });

  afterAll(async () => {
    if (prisma) {
      const ids = [tenantAId, tenantBId].filter((id): id is string =>
        Boolean(id),
      );
      if (ids.length > 0) {
        await prisma.securityAuditLog.deleteMany({
          where: { tenantId: { in: ids } },
        });
        await prisma.tenant.deleteMany({
          where: { id: { in: ids } },
        });
      }
    }
    if (app) {
      await app.close();
    }
  });

  it('encrypts/decrypts secrets with AES-256-GCM and rejects tampered ciphertext', () => {
    const plaintext = '012180001234567897';
    const encrypted = encryptionService.encrypt(plaintext);

    expect(encrypted).not.toContain(plaintext);
    expect(encryptionService.decrypt(encrypted)).toBe(plaintext);

    const parts = encrypted.split(':');
    expect(parts.length).toBe(3);
    const tampered = `${parts[0]}:${parts[1]}:${parts[2].slice(0, -4)}ffff`;
    expect(() => encryptionService.decrypt(tampered)).toThrow();
  });

  it('enforces strict multi-tenant isolation across REST and signed storage paths', async () => {
    const custRes = await request(app.getHttpServer())
      .post('/api/customers')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        fullName: 'Cliente Aislado E2E',
        phone: `+5255${String(uniqueSuffix).slice(-8)}`,
        email: `cliente-a-${uniqueSuffix}@test.local`,
        tags: ['VIP'],
      })
      .expect(201);

    customerAId = custRes.body.id as string;

    // Tenant B cannot read or mutate Tenant A customer
    await request(app.getHttpServer())
      .get(`/api/customers/${customerAId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/customers/${customerAId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ fullName: 'Intento B' })
      .expect(404);

    // Tenant B cannot request signed URL for Tenant A storage prefix
    await request(app.getHttpServer())
      .get(`/api/storage/signed-url?path=${tenantAId}/logos/logo.png`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(403);
  });

  it('rejects invalid or missing webhook signatures on Meta WhatsApp and PayPal endpoints', async () => {
    await request(app.getHttpServer())
      .post('/api/webhooks/whatsapp')
      .send({ object: 'whatsapp_business_account', entry: [] })
      .expect(401);

    const fakeHmac = crypto
      .createHmac('sha256', 'wrong-secret')
      .update('{}')
      .digest('hex');

    await request(app.getHttpServer())
      .post('/api/webhooks/whatsapp')
      .set('X-Hub-Signature-256', `sha256=${fakeHmac}`)
      .send({})
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/webhooks/paypal')
      .send({ event_type: 'PAYMENT.CAPTURE.COMPLETED' })
      .expect(401);
  });

  it('enforces PlanGuard feature gating and resource quota limits (PLAN_LIMIT_REACHED)', async () => {
    // FREE tenant cannot access PRO feature endpoint
    const featureRes = await request(app.getHttpServer())
      .get('/api/payments/pending')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(403);

    expect(featureRes.body.code).toBe('PLAN_LIMIT_REACHED');

    // FREE plan allows maxResources = 2 -> creating 3rd fails with 403 PLAN_LIMIT_REACHED
    await request(app.getHttpServer())
      .post('/api/resources')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Silla 1', typeLabel: 'Silla' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/resources')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Silla 2', typeLabel: 'Silla' })
      .expect(201);

    const quotaRes = await request(app.getHttpServer())
      .post('/api/resources')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Silla 3', typeLabel: 'Silla' })
      .expect(403);

    expect(quotaRes.body.code).toBe('PLAN_LIMIT_REACHED');
  });

  it('blocks OWNER and non-2FA tokens on /api/admin/* endpoints', async () => {
    await request(app.getHttpServer())
      .get('/api/admin/metrics')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(403);

    const adminUser = await prisma.user.findUnique({
      where: { email: 'admin@empleadodigital.local' },
      select: { id: true, email: true },
    });

    if (adminUser) {
      const unverifiedAdminJwt = await tokenService.signAccessToken({
        userId: adminUser.id,
        email: adminUser.email,
        role: UserRole.SUPER_ADMIN,
        tenantId: null,
        twoFactorVerified: false,
      });

      const res = await request(app.getHttpServer())
        .get('/api/admin/metrics')
        .set('Authorization', `Bearer ${unverifiedAdminJwt}`)
        .expect(403);

      expect(res.body.code).toBe('ADMIN_2FA_REQUIRED');
    }
  });
});
