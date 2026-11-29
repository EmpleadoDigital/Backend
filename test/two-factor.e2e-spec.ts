import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { authenticator } from 'otplib';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/core/prisma/prisma.service.js';

describe('Two-Factor Authentication (2FA TOTP & Backup Codes) (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const uniqueSuffix = Date.now();
  const testEmail = `e2e-2fa-${uniqueSuffix}@test.local`;
  const testPassword = 'Password123!';
  let createdTenantId: string | null = null;
  let createdUserId: string | null = null;
  let accessToken = '';
  let totpSecret = '';
  let backupCodes: string[] = [];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication({ rawBody: true });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (prisma) {
      if (createdUserId) {
        await prisma.twoFactorBackupCode.deleteMany({
          where: { userId: createdUserId },
        });
        await prisma.securityAuditLog.deleteMany({
          where: { userId: createdUserId },
        });
        await prisma.refreshToken.deleteMany({
          where: { userId: createdUserId },
        });
      }
      if (createdTenantId) {
        await prisma.tenant.deleteMany({
          where: { id: createdTenantId },
        });
      }
    }
    if (app) {
      await app.close();
    }
  });

  it('registers a user and requests 2FA setup', async () => {
    const regRes = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `Tenant 2FA ${uniqueSuffix}`,
        fullName: 'Usuario 2FA Test',
        email: testEmail,
        password: testPassword,
      })
      .expect(201);

    accessToken = regRes.body.accessToken;
    createdUserId = regRes.body.user.id;
    createdTenantId = regRes.body.user.tenant?.id ?? null;

    const setupRes = await request(app.getHttpServer())
      .post('/api/auth/2fa/setup')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(setupRes.body.secret).toBeDefined();
    expect(setupRes.body.otpauthUrl).toContain('otpauth://totp/');
    expect(setupRes.body.qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);

    totpSecret = setupRes.body.secret;
  });

  it('enables 2FA with valid TOTP code and stores encrypted secret + 8 backup codes', async () => {
    const validCode = authenticator.generate(totpSecret);

    const enableRes = await request(app.getHttpServer())
      .post('/api/auth/2fa/enable')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        secret: totpSecret,
        code: validCode,
      })
      .expect(201);

    expect(enableRes.body.success).toBe(true);
    expect(enableRes.body.backupCodes).toHaveLength(8);
    backupCodes = enableRes.body.backupCodes;

    const dbUser = await prisma.user.findUnique({
      where: { id: createdUserId! },
      include: { backupCodes: true },
    });

    expect(dbUser?.twoFactorEnabled).toBe(true);
    expect(dbUser?.twoFactorSecretEnc).toBeDefined();
    expect(dbUser?.twoFactorSecretEnc).not.toBe(totpSecret);
    expect(dbUser?.backupCodes).toHaveLength(8);
  });

  it('returns 2fa_pending on login and allows authentication via TOTP verification', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: testEmail,
        password: testPassword,
      })
      .expect(200);

    expect(loginRes.body.status).toBe('2fa_pending');
    expect(loginRes.body.tempToken).toBeDefined();
    expect(loginRes.body.expiresIn).toBe(300);

    const tempToken = loginRes.body.tempToken;

    // Invalid code returns 401
    await request(app.getHttpServer())
      .post('/api/auth/2fa/verify')
      .send({
        tempToken,
        code: '000000',
      })
      .expect(401);

    // Valid code returns authenticated tokens
    const validCode = authenticator.generate(totpSecret);
    const verifyRes = await request(app.getHttpServer())
      .post('/api/auth/2fa/verify')
      .send({
        tempToken,
        code: validCode,
      })
      .expect(200);

    expect(verifyRes.body.status).toBe('authenticated');
    expect(verifyRes.body.accessToken).toBeDefined();
    expect(verifyRes.body.refreshToken).toBeDefined();
    expect(verifyRes.body.user.twoFactorEnabled).toBe(true);

    accessToken = verifyRes.body.accessToken;
  });

  it('allows authentication via single-use backup code and prevents reuse', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: testEmail,
        password: testPassword,
      })
      .expect(200);

    const tempToken = loginRes.body.tempToken;
    const backupCodeToUse = backupCodes[0];

    const verifyRes = await request(app.getHttpServer())
      .post('/api/auth/2fa/verify')
      .send({
        tempToken,
        code: backupCodeToUse,
      })
      .expect(200);

    expect(verifyRes.body.status).toBe('authenticated');

    // Second login trying to reuse the same backup code must fail
    const secondLoginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: testEmail,
        password: testPassword,
      })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/auth/2fa/verify')
      .send({
        tempToken: secondLoginRes.body.tempToken,
        code: backupCodeToUse,
      })
      .expect(401);
  });

  it('lists active sessions and revokes them on /security/sessions', async () => {
    const sessionsRes = await request(app.getHttpServer())
      .get('/api/security/sessions')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(Array.isArray(sessionsRes.body)).toBe(true);
    expect(sessionsRes.body.length).toBeGreaterThanOrEqual(1);

    const revokeRes = await request(app.getHttpServer())
      .delete('/api/security/sessions')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(revokeRes.body.success).toBe(true);
  });

  it('disables 2FA and allows direct login afterwards', async () => {
    const disableRes = await request(app.getHttpServer())
      .post('/api/auth/2fa/disable')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        password: testPassword,
      })
      .expect(200);

    expect(disableRes.body.success).toBe(true);

    const directLoginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: testEmail,
        password: testPassword,
      })
      .expect(200);

    expect(directLoginRes.body.status).toBe('authenticated');
    expect(directLoginRes.body.user.twoFactorEnabled).toBe(false);
  });
});
