import { JwtService } from '@nestjs/jwt';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../config/app-config.service.js';
import { REALTIME_EVENTS } from './realtime-events.type.js';
import { RealtimeGateway } from './realtime.gateway.js';

describe('RealtimeGateway', () => {
  let gateway: RealtimeGateway;
  let mockJwtService: any;
  let mockAppConfig: any;
  let mockServer: any;

  beforeEach(() => {
    mockJwtService = {
      verifyAsync: vi.fn(),
    };
    mockAppConfig = {
      jwtAccessSecret: 'super-secret-key-that-is-at-least-32-chars-long',
    };
    mockServer = {
      to: vi.fn().mockReturnThis(),
      emit: vi.fn().mockReturnValue(true),
    };

    gateway = new RealtimeGateway(
      mockJwtService as JwtService,
      mockAppConfig as AppConfigService,
    );
    gateway.server = mockServer;
  });

  const createMockSocket = (authHeader?: string, rawToken?: string) => {
    return {
      id: 'socket-123',
      handshake: {
        auth: rawToken ? { token: rawToken } : {},
        headers: authHeader ? { authorization: authHeader } : {},
      },
      data: {},
      disconnect: vi.fn(),
      join: vi.fn().mockResolvedValue(undefined),
    } as any;
  };

  describe('handleConnection', () => {
    it('disconnects socket when token is missing', async () => {
      const socket = createMockSocket();
      await gateway.handleConnection(socket);

      expect(socket.disconnect).toHaveBeenCalledWith(true);
      expect(socket.join).not.toHaveBeenCalled();
    });

    it('disconnects socket when token is invalid or expired', async () => {
      const socket = createMockSocket('Bearer invalid-token');
      mockJwtService.verifyAsync.mockRejectedValue(new Error('Invalid token'));

      await gateway.handleConnection(socket);

      expect(socket.disconnect).toHaveBeenCalledWith(true);
      expect(socket.join).not.toHaveBeenCalled();
    });

    it('authenticates valid token, joins tenant room and user room', async () => {
      const socket = createMockSocket('Bearer valid-token');
      mockJwtService.verifyAsync.mockResolvedValue({
        sub: 'user-123',
        email: 'user@test.local',
        role: 'OWNER',
        tenantId: 'tenant-abc',
        type: 'access',
      });

      await gateway.handleConnection(socket);

      expect(socket.disconnect).not.toHaveBeenCalled();
      expect(socket.join).toHaveBeenCalledWith('tenant:tenant-abc');
      expect(socket.join).toHaveBeenCalledWith('user:user-123');
      expect(socket.data.user).toBeDefined();
      expect(socket.data.user.tenantId).toBe('tenant-abc');
    });

    it('joins super_admin room when user has SUPER_ADMIN role', async () => {
      const socket = createMockSocket(undefined, 'admin-token');
      mockJwtService.verifyAsync.mockResolvedValue({
        sub: 'admin-1',
        role: 'SUPER_ADMIN',
        tenantId: null,
        type: 'access',
      });

      await gateway.handleConnection(socket);

      expect(socket.join).toHaveBeenCalledWith('super_admin');
      expect(socket.join).toHaveBeenCalledWith('user:admin-1');
    });
  });

  describe('emission methods', () => {
    it('emits event strictly to tenant room tenant:{tenantId}', () => {
      const result = gateway.emitToTenant('tenant-abc', REALTIME_EVENTS.APPOINTMENT_CREATED, {
        id: 'appt-1',
      });

      expect(result).toBe(true);
      expect(mockServer.to).toHaveBeenCalledWith('tenant:tenant-abc');
      expect(mockServer.emit).toHaveBeenCalledWith(
        REALTIME_EVENTS.APPOINTMENT_CREATED,
        expect.objectContaining({
          event: REALTIME_EVENTS.APPOINTMENT_CREATED,
          tenantId: 'tenant-abc',
          data: { id: 'appt-1' },
        }),
      );
    });

    it('emits event strictly to user room user:{userId}', () => {
      const result = gateway.emitToUser('user-1', REALTIME_EVENTS.SECURITY_ALERT, {
        message: 'Intento de acceso bloqueado',
      });

      expect(result).toBe(true);
      expect(mockServer.to).toHaveBeenCalledWith('user:user-1');
      expect(mockServer.emit).toHaveBeenCalledWith(
        REALTIME_EVENTS.SECURITY_ALERT,
        expect.objectContaining({
          event: REALTIME_EVENTS.SECURITY_ALERT,
          tenantId: 'USER_PRIVATE',
        }),
      );
    });
  });
});
