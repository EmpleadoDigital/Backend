import { Module } from '@nestjs/common';
import { TenantController } from './controllers/tenant.controller.js';
import { TenantRepository } from './repositories/tenant.repository.js';
import { GoogleMapsService } from './services/google-maps.service.js';
import { TenantService } from './services/tenant.service.js';

@Module({
  controllers: [TenantController],
  providers: [TenantService, TenantRepository, GoogleMapsService],
  exports: [TenantService, TenantRepository, GoogleMapsService],
})
export class TenantModule {}
