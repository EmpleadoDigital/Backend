import { Module } from '@nestjs/common';
import { AppointmentsController } from './controllers/appointments.controller.js';
import { AppointmentsRepository } from './repositories/appointments.repository.js';
import { AppointmentsSlotService } from './services/appointments-slot.service.js';
import { AppointmentsService } from './services/appointments.service.js';
import { CalendarBridgeService } from './services/calendar-bridge.service.js';

@Module({
  controllers: [AppointmentsController],
  providers: [
    AppointmentsRepository,
    AppointmentsService,
    AppointmentsSlotService,
    CalendarBridgeService,
  ],
  exports: [
    AppointmentsRepository,
    AppointmentsService,
    AppointmentsSlotService,
    CalendarBridgeService,
  ],
})
export class AppointmentsModule {}
