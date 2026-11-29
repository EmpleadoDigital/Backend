import { Injectable } from '@nestjs/common';
import { Prisma, SecurityEventType } from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';

export interface EnableTwoFactorParams {
  userId: string;
  tenantId: string | null;
  twoFactorSecretEnc: string;
  backupCodeHashes: string[];
  ipAddress?: string;
}

export interface ReplaceBackupCodesParams {
  userId: string;
  tenantId: string | null;
  backupCodeHashes: string[];
  ipAddress?: string;
}

export interface CreateAuditLogParams {
  tenantId: string | null;
  userId: string | null;
  eventType: SecurityEventType;
  ipAddress?: string;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class TwoFactorRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findUserWith2FaById(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        backupCodes: {
          where: { usedAt: null },
        },
      },
    });
  }

  async enableTwoFactor(params: EnableTwoFactorParams) {
    return this.prisma.$transaction(async (tx) => {
      const updatedUser = await tx.user.update({
        where: { id: params.userId },
        data: {
          twoFactorEnabled: true,
          twoFactorSecretEnc: params.twoFactorSecretEnc,
        },
      });

      await tx.twoFactorBackupCode.deleteMany({
        where: { userId: params.userId },
      });

      await tx.twoFactorBackupCode.createMany({
        data: params.backupCodeHashes.map((codeHash) => ({
          userId: params.userId,
          codeHash,
        })),
      });

      await tx.securityAuditLog.create({
        data: {
          tenantId: params.tenantId,
          userId: params.userId,
          eventType: SecurityEventType.TWO_FACTOR_ENABLED,
          ipAddress: params.ipAddress ?? null,
          metadataJson: { action: 'enable_2fa', codesCount: params.backupCodeHashes.length },
        },
      });

      return updatedUser;
    });
  }

  async disableTwoFactor(params: {
    userId: string;
    tenantId: string | null;
    ipAddress?: string;
  }) {
    return this.prisma.$transaction(async (tx) => {
      const updatedUser = await tx.user.update({
        where: { id: params.userId },
        data: {
          twoFactorEnabled: false,
          twoFactorSecretEnc: null,
        },
      });

      await tx.twoFactorBackupCode.deleteMany({
        where: { userId: params.userId },
      });

      await tx.securityAuditLog.create({
        data: {
          tenantId: params.tenantId,
          userId: params.userId,
          eventType: SecurityEventType.TWO_FACTOR_DISABLED,
          ipAddress: params.ipAddress ?? null,
          metadataJson: { action: 'disable_2fa' },
        },
      });

      return updatedUser;
    });
  }

  async replaceBackupCodes(params: ReplaceBackupCodesParams) {
    return this.prisma.$transaction(async (tx) => {
      await tx.twoFactorBackupCode.deleteMany({
        where: { userId: params.userId },
      });

      await tx.twoFactorBackupCode.createMany({
        data: params.backupCodeHashes.map((codeHash) => ({
          userId: params.userId,
          codeHash,
        })),
      });

      await tx.securityAuditLog.create({
        data: {
          tenantId: params.tenantId,
          userId: params.userId,
          eventType: SecurityEventType.SECRET_UPDATED,
          ipAddress: params.ipAddress ?? null,
          metadataJson: { action: 'regenerate_backup_codes', count: params.backupCodeHashes.length },
        },
      });
    });
  }

  async consumeBackupCode(backupCodeId: string) {
    return this.prisma.twoFactorBackupCode.update({
      where: { id: backupCodeId },
      data: { usedAt: new Date() },
    });
  }

  async createAuditLog(params: CreateAuditLogParams) {
    return this.prisma.securityAuditLog.create({
      data: {
        tenantId: params.tenantId,
        userId: params.userId,
        eventType: params.eventType,
        ipAddress: params.ipAddress ?? null,
        metadataJson: (params.metadata as Prisma.InputJsonValue) ?? Prisma.JsonNull,
      },
    });
  }

  async listActiveSessions(userId: string) {
    return this.prisma.refreshToken.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        familyId: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        expiresAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeSession(userId: string, sessionId: string) {
    const result = await this.prisma.refreshToken.updateMany({
      where: {
        id: sessionId,
        userId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
    return result.count;
  }

  async revokeAllSessions(userId: string, exceptSessionId?: string) {
    const result = await this.prisma.refreshToken.updateMany({
      where: {
        userId,
        revokedAt: null,
        id: exceptSessionId ? { not: exceptSessionId } : undefined,
      },
      data: {
        revokedAt: new Date(),
      },
    });
    return result.count;
  }
}
