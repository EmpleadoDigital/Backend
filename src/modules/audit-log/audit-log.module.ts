import { Global, Module } from '@nestjs/common';
import { AuditLogRepository } from './repositories/audit-log.repository.js';
import { AuditLogService } from './services/audit-log.service.js';

@Global()
@Module({
  providers: [AuditLogService, AuditLogRepository],
  exports: [AuditLogService, AuditLogRepository],
})
export class AuditLogModule {}
