import { Module } from '@nestjs/common';
import { SchedulerRepository } from './repositories/scheduler.repository.js';
import { AgendaSchedulerService } from './services/agenda-scheduler.service.js';

@Module({
  providers: [SchedulerRepository, AgendaSchedulerService],
  exports: [AgendaSchedulerService],
})
export class SchedulerModule {}
