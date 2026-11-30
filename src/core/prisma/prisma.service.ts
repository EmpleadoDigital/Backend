import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AppConfigService } from '../config/app-config.service.js';
import { TenantContextService } from '../security/tenant-context.service.js';
import { createTenantExtension } from './prisma-tenant.extension.js';

function resolveDatabaseUrl(rawUrl?: string): string | undefined {
  if (!rawUrl || !rawUrl.includes('pgbouncer=true')) {
    return rawUrl;
  }

  let resolved = rawUrl;
  if (!resolved.includes('connection_limit=')) {
    resolved += (resolved.includes('?') ? '&' : '?') + 'connection_limit=3';
  }
  if (!resolved.includes('pool_timeout=')) {
    resolved += (resolved.includes('?') ? '&' : '?') + 'pool_timeout=30';
  }
  if (!resolved.includes('connect_timeout=')) {
    resolved += (resolved.includes('?') ? '&' : '?') + 'connect_timeout=30';
  }
  return resolved;
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);
  readonly extendedClient?: any;

  constructor(
    private readonly appConfig: AppConfigService,
    @Optional() private readonly tenantContext?: TenantContextService,
  ) {
    const databaseUrl = resolveDatabaseUrl(appConfig.databaseUrl);
    super({
      ...(databaseUrl ? { datasources: { db: { url: databaseUrl } } } : {}),
      transactionOptions: {
        maxWait: 10_000,
        timeout: 20_000,
      },
    });

    if (this.tenantContext) {
      this.extendedClient = this.$extends(createTenantExtension(this.tenantContext));
      return new Proxy(this, {
        get(target, prop, receiver) {
          if (
            target.extendedClient &&
            prop in target.extendedClient &&
            typeof prop === 'string' &&
            !prop.startsWith('$') &&
            prop !== 'onModuleInit' &&
            prop !== 'onModuleDestroy' &&
            prop !== 'isHealthy'
          ) {
            return target.extendedClient[prop];
          }
          return Reflect.get(target, prop, receiver);
        },
      });
    }
  }

  async onModuleInit(): Promise<void> {
    if (!this.appConfig.databaseUrl) {
      this.logger.warn('DATABASE_URL not configured; skipping Prisma $connect');
      return;
    }
    await this.$connect();
    this.logger.log('Prisma connected to PostgreSQL database');
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.appConfig.databaseUrl) {
      return;
    }
    await this.$disconnect();
  }

  async isHealthy(): Promise<boolean> {
    if (!this.appConfig.databaseUrl) {
      return false;
    }
    try {
      await this.$queryRaw`SELECT 1`;
      return true;
    } catch (error) {
      this.logger.warn(
        `Database health check failed: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      return false;
    }
  }
}
