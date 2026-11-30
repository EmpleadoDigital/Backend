import { Module } from '@nestjs/common';
import { AppointmentsController } from './controllers/appointments.controller.js';
import { AppointmentsRepository } from './repositories/appointments.repository.js';
import { AppointmentsService } from './services/appointments.service.js';
import { CalendarBridgeService } from './services/calendar-bridge.service.js';

@Module({
  controllers: [AppointmentsController],
  providers: [
    AppointmentsRepository,
    AppointmentsService,
    CalendarBridgeService,
  ],
  exports: [
    AppointmentsRepository,
    AppointmentsService,
    CalendarBridgeService,
  ],
})
export class AppointmentsModule {}
