import { Module } from '@nestjs/common';
import { AdminController } from './controllers/admin.controller.js';
import { SuperAdminTwoFactorGuard } from './guards/super-admin-two-factor.guard.js';
import { AdminRepository } from './repositories/admin.repository.js';
import { AdminService } from './services/admin.service.js';

@Module({
  controllers: [AdminController],
  providers: [AdminRepository, AdminService, SuperAdminTwoFactorGuard],
  exports: [AdminRepository, AdminService],
})
export class AdminModule {}
