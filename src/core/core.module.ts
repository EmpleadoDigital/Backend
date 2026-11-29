import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppConfigModule } from './config/app-config.module.js';
import { AppConfigService } from './config/app-config.service.js';
import { GlobalHttpExceptionFilter } from './filters/http-exception.filter.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { EncryptionService } from './security/encryption.service.js';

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
    EncryptionService,
  ],
  exports: [AppConfigModule, PrismaModule, EncryptionService],
})
export class CoreModule {}
