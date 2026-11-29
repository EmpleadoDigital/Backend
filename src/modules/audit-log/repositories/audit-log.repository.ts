import { Injectable } from '@nestjs/common';
import { Prisma, SecurityEventType } from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';

export interface CreateSecurityAuditLogData {
  tenantId?: string | null;
  userId?: string | null;
  eventType: SecurityEventType;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}

export interface FindAuditLogsParams {
  userId?: string;
  tenantId?: string | null;
  eventType?: SecurityEventType;
  isSuperAdmin?: boolean;
  page: number;
  limit: number;
}

@Injectable()
export class AuditLogRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createLog(data: CreateSecurityAuditLogData) {
    return this.prisma.securityAuditLog.create({
      data: {
        tenantId: data.tenantId ?? null,
        userId: data.userId ?? null,
        eventType: data.eventType,
        ipAddress: data.ipAddress ?? null,
        metadataJson: (data.metadata as Prisma.InputJsonValue) ?? Prisma.JsonNull,
      },
    });
  }

  async findLogs(params: FindAuditLogsParams) {
    const where: Prisma.SecurityAuditLogWhereInput = {};

    if (params.eventType) {
      where.eventType = params.eventType;
    }

    if (!params.isSuperAdmin) {
      if (params.tenantId) {
        where.tenantId = params.tenantId;
      } else if (params.userId) {
        where.userId = params.userId;
      }
    }

    const skip = (params.page - 1) * params.limit;

    const [data, total] = await Promise.all([
      this.prisma.securityAuditLog.findMany({
        where,
        skip,
        take: params.limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.securityAuditLog.count({ where }),
    ]);

    return { data, total };
  }
}
