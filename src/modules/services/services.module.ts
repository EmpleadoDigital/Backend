import { Module } from '@nestjs/common';
import { ServicesController } from './controllers/services.controller.js';
import { ServicesRepository } from './repositories/services.repository.js';
import { ServicesService } from './services/services.service.js';

@Module({
  controllers: [ServicesController],
  providers: [ServicesService, ServicesRepository],
  exports: [ServicesService, ServicesRepository],
})
export class ServicesModule {}
