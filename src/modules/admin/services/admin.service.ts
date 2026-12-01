import { Injectable } from '@nestjs/common';
import { REALTIME_EVENTS } from '../../../core/realtime/realtime-events.type.js';
import { RealtimeService } from '../../../core/realtime/realtime.service.js';
import type {
  AdminSecurityLogsQueryDto,
  AdminTenantsQueryDto,
  AdminUpdateTenantDto,
} from '../dto/admin.dto.js';
import { AdminRepository } from '../repositories/admin.repository.js';

@Injectable()
export class AdminService {
  constructor(
    private readonly repository: AdminRepository,
    private readonly realtimeService: RealtimeService,
  ) {}

  getMetrics() {
    return this.repository.getPlatformMetrics();
  }

  listTenants(query: AdminTenantsQueryDto) {
    return this.repository.listTenants(query);
  }

  async updateTenantOverride(params: {
    tenantId: string;
    actorUserId: string;
    ipAddress?: string;
    dto: AdminUpdateTenantDto;
  }) {
    const result = await this.repository.updateTenantOverride({
      tenantId: params.tenantId,
      actorUserId: params.actorUserId,
      ipAddress: params.ipAddress,
      planCode: params.dto.planCode,
      isActive: params.dto.isActive,
      subscriptionStatus: params.dto.subscriptionStatus,
      reason: params.dto.reason,
    });

    if (result.planChanged) {
      this.realtimeService.emitToTenant(
        params.tenantId,
        REALTIME_EVENTS.SUBSCRIPTION_UPDATED,
        {
          planCode: result.planCode,
          status: result.subscriptionStatus,
          isActive: result.isActive,
          source: 'super_admin_override',
        },
      );
    }

    return result;
  }

  listSecurityLogs(query: AdminSecurityLogsQueryDto) {
    return this.repository.listSecurityLogs(query);
  }
}
