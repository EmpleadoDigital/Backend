import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { SchedulerModule } from '../scheduler/scheduler.module.js';
import { GoogleCalendarWebhookController } from './controllers/google-calendar-webhook.controller.js';
import { GoogleCalendarController } from './controllers/google-calendar.controller.js';
import { GoogleCalendarRepository } from './repositories/google-calendar.repository.js';
import { GoogleCalendarService } from './services/google-calendar.service.js';

@Module({
  imports: [AppointmentsModule, SchedulerModule],
  controllers: [GoogleCalendarController, GoogleCalendarWebhookController],
  providers: [GoogleCalendarRepository, GoogleCalendarService],
  exports: [GoogleCalendarService],
})
export class GoogleCalendarModule {}
