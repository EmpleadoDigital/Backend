import { Module } from '@nestjs/common';
import { OnboardingController } from './controllers/onboarding.controller.js';
import { OnboardingRepository } from './repositories/onboarding.repository.js';
import { OnboardingService } from './services/onboarding.service.js';

@Module({
  controllers: [OnboardingController],
  providers: [OnboardingService, OnboardingRepository],
  exports: [OnboardingService],
})
export class OnboardingModule {}
