import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { CoreModule } from './core/core.module.js';
import { RealtimeModule } from './core/realtime/realtime.module.js';
import { StorageModule } from './core/storage/storage.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { AuditLogModule } from './modules/audit-log/audit-log.module.js';
import { AppointmentsModule } from './modules/appointments/appointments.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CopilotModule } from './modules/copilot/copilot.module.js';
import { CustomersModule } from './modules/customers/customers.module.js';
import { DiscountRulesModule } from './modules/discount-rules/discount-rules.module.js';
import { GoogleCalendarModule } from './modules/google-calendar/google-calendar.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { OnboardingModule } from './modules/onboarding/onboarding.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { PlansModule } from './modules/plans/plans.module.js';
import { ProductsModule } from './modules/products/products.module.js';
import { PromotionsModule } from './modules/promotions/promotions.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { ResourcesModule } from './modules/resources/resources.module.js';
import { SalesModule } from './modules/sales/sales.module.js';
import { SchedulerModule } from './modules/scheduler/scheduler.module.js';
import { ServicesModule } from './modules/services/services.module.js';
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module.js';
import { TenantModule } from './modules/tenant/tenant.module.js';
import { WhatsAppModule } from './modules/whatsapp/whatsapp.module.js';

@Module({
  imports: [
    CoreModule,
    RealtimeModule,
    StorageModule,
    ScheduleModule.forRoot(),
    AdminModule,
    AppointmentsModule,
    AuthModule,
    AuditLogModule,
    CopilotModule,
    CustomersModule,
    DiscountRulesModule,
    GoogleCalendarModule,
    HealthModule,
    OnboardingModule,
    PaymentsModule,
    PlansModule,
    ProductsModule,
    PromotionsModule,
    ReportsModule,
    ResourcesModule,
    SalesModule,
    SchedulerModule,
    ServicesModule,
    SubscriptionsModule,
    TenantModule,
    WhatsAppModule,
  ],
})
export class AppModule {}
