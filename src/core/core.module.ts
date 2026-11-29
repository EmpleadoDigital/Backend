import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppConfigModule } from './config/app-config.module.js';
import { AppConfigService } from './config/app-config.service.js';
import { GlobalHttpExceptionFilter } from './filters/http-exception.filter.js';
import { RolesGuard } from './guards/roles.guard.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { EncryptionService } from './security/encryption.service.js';
import { TenantContextService } from './security/tenant-context.service.js';
import { TenantGuard } from './security/tenant.guard.js';
import { TenantInterceptor } from './security/tenant.interceptor.js';

@Global()
@Module({
  imports: [
    AppConfigModule,
    PrismaModule,
    ThrottlerModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        throttlers: [
          {
            ttl: config.throttleTtlMs,
            limit: config.throttleLimit,
          },
        ],
      }),
    }),
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_FILTER,
      useClass: GlobalHttpExceptionFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: TenantInterceptor,
    },
    EncryptionService,
    TenantContextService,
    TenantGuard,
    RolesGuard,
  ],
  exports: [
    AppConfigModule,
    PrismaModule,
    EncryptionService,
    TenantContextService,
    TenantGuard,
    RolesGuard,
  ],
})
export class CoreModule {}
