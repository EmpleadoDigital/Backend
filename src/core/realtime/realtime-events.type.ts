export const REALTIME_EVENTS = {
  SECURITY_ALERT: 'security:alert',
  APPOINTMENT_CREATED: 'appointment:created',
  APPOINTMENT_UPDATED: 'appointment:updated',
  INVENTORY_LOW_STOCK: 'inventory:low_stock',
  WHATSAPP_MESSAGE: 'whatsapp:message',
  WHATSAPP_STATUS_UPDATED: 'whatsapp:status_updated',
  ESCALATION_CREATED: 'escalation:created',
  COPILOT_PLAN_READY: 'copilot:plan_ready',
  COPILOT_EXECUTION_PROGRESS: 'copilot:execution_progress',
  PAYMENT_CAPTURED: 'payment:captured',
  SUBSCRIPTION_UPDATED: 'subscription:updated',
  PROMOTION_SENT: 'promotion:sent',
} as const;

export type RealtimeEvent =
  (typeof REALTIME_EVENTS)[keyof typeof REALTIME_EVENTS];

export interface RealtimeEventPayload<T = unknown> {
  event: RealtimeEvent;
  tenantId: string;
  timestamp: string;
  data: T;
}
