import { Injectable } from '@nestjs/common';
import type { RealtimeEvent } from './realtime-events.type.js';
import { RealtimeGateway } from './realtime.gateway.js';

@Injectable()
export class RealtimeService {
  constructor(private readonly gateway: RealtimeGateway) {}

  emitToTenant<T>(tenantId: string, event: RealtimeEvent, data: T): boolean {
    return this.gateway.emitToTenant(tenantId, event, data);
  }

  emitToUser<T>(userId: string, event: RealtimeEvent, data: T): boolean {
    return this.gateway.emitToUser(userId, event, data);
  }
}
