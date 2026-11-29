import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import type { AccessTokenPayload } from '../../modules/auth/entities/authenticated-user.entity.js';
import { AppConfigService } from '../config/app-config.service.js';
import type {
  RealtimeEvent,
  RealtimeEventPayload,
} from './realtime-events.type.js';

@WebSocketGateway({
  cors: {
    origin: '*',
    credentials: true,
  },
  namespace: '/',
})
export class RealtimeGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly appConfig: AppConfigService,
  ) {}

  afterInit() {
    this.logger.log('Socket.IO Realtime Gateway initialized');
  }

  async handleConnection(client: Socket): Promise<void> {
    try {
      const rawToken =
        client.handshake.auth?.token ||
        (client.handshake.headers?.authorization as string | undefined);

      if (!rawToken) {
        this.logger.warn(
          `Socket ${client.id} rejected: missing authentication token`,
        );
        client.disconnect(true);
        return;
      }

      const token = rawToken.startsWith('Bearer ')
        ? rawToken.slice(7).trim()
        : rawToken.trim();

      const secret = this.appConfig.jwtAccessSecret;
      if (!secret) {
        this.logger.error('JWT_ACCESS_SECRET not configured');
        client.disconnect(true);
        return;
      }

      const payload = await this.jwtService.verifyAsync<AccessTokenPayload>(
        token,
        { secret },
      );

      if (payload.type !== 'access' || typeof payload.sub !== 'string') {
        this.logger.warn(`Socket ${client.id} rejected: invalid token payload`);
        client.disconnect(true);
        return;
      }

      client.data.user = payload;

      // Join isolated tenant room
      if (payload.tenantId) {
        await client.join(`tenant:${payload.tenantId}`);
        this.logger.debug(
          `Socket ${client.id} joined tenant room: tenant:${payload.tenantId}`,
        );
      }

      // Join private user room
      await client.join(`user:${payload.sub}`);

      // If SUPER_ADMIN, join system broadcast room
      if (payload.role === 'SUPER_ADMIN') {
        await client.join('super_admin');
      }

      this.logger.log(
        `Socket authenticated: ${client.id} (User: ${payload.sub}, Tenant: ${payload.tenantId ?? 'NONE'})`,
      );
    } catch (error) {
      this.logger.warn(
        `Socket ${client.id} handshake authentication failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    this.logger.debug(`Socket disconnected: ${client.id}`);
  }

  emitToTenant<T>(
    tenantId: string,
    event: RealtimeEvent,
    data: T,
  ): boolean {
    if (!this.server) {
      this.logger.warn('Socket.IO server not ready, skipping tenant emission');
      return false;
    }

    const payload: RealtimeEventPayload<T> = {
      event,
      tenantId,
      timestamp: new Date().toISOString(),
      data,
    };

    return this.server.to(`tenant:${tenantId}`).emit(event, payload);
  }

  emitToUser<T>(
    userId: string,
    event: RealtimeEvent,
    data: T,
  ): boolean {
    if (!this.server) {
      this.logger.warn('Socket.IO server not ready, skipping user emission');
      return false;
    }

    const payload: RealtimeEventPayload<T> = {
      event,
      tenantId: 'USER_PRIVATE',
      timestamp: new Date().toISOString(),
      data,
    };

    return this.server.to(`user:${userId}`).emit(event, payload);
  }
}
