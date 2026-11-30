import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ResourcesController } from './controllers/resources.controller.js';
import { ResourcesRepository } from './repositories/resources.repository.js';
import { ResourcesService } from './services/resources.service.js';

@Module({
  imports: [AuthModule],
  controllers: [ResourcesController],
  providers: [ResourcesService, ResourcesRepository],
  exports: [ResourcesService, ResourcesRepository],
})
export class ResourcesModule {}
