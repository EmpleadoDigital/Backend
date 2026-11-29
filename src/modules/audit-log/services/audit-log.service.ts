import { Injectable } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import type {
  AuditLogItemDto,
  AuditLogQueryDto,
  PaginatedAuditLogsResponseDto,
} from '../dto/audit-log.dto.js';
import {
  AuditLogRepository,
  type CreateSecurityAuditLogData,
} from '../repositories/audit-log.repository.js';

@Injectable()
export class AuditLogService {
  constructor(private readonly auditLogRepository: AuditLogRepository) {}

  async logEvent(data: CreateSecurityAuditLogData) {
    return this.auditLogRepository.createLog(data);
  }

  async getAuditLogs(
    user: AuthenticatedUser,
    query: AuditLogQueryDto,
  ): Promise<PaginatedAuditLogsResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const isSuperAdmin = user.role === UserRole.SUPER_ADMIN;

    const { data, total } = await this.auditLogRepository.findLogs({
      userId: user.userId,
      tenantId: user.tenantId,
      eventType: query.eventType,
      isSuperAdmin,
      page,
      limit,
    });

    const items: AuditLogItemDto[] = data.map((log) => ({
      id: log.id,
      eventType: log.eventType,
      ipAddress: log.ipAddress,
      userId: log.userId,
      tenantId: log.tenantId,
      metadata: (log.metadataJson as Record<string, unknown> | null) ?? null,
      createdAt: log.createdAt,
    }));

    return {
      data: items,
      total,
      page,
      limit,
    };
  }
}
