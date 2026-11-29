import { Global, Module } from '@nestjs/common';
import { PlansController } from './controllers/plans.controller.js';
import { PlanGuard } from './guards/plan.guard.js';
import { PlansRepository } from './repositories/plans.repository.js';
import { PlansService } from './services/plans.service.js';

@Global()
@Module({
  controllers: [PlansController],
  providers: [PlansService, PlansRepository, PlanGuard],
  exports: [PlansService, PlansRepository, PlanGuard],
})
export class PlansModule {}
