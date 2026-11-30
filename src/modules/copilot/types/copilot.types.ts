import type { FunctionDeclaration } from '@google/genai';

export interface CopilotConfirmationItem {
  appointmentId: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  serviceName: string;
  startAt: string;
  messageText: string;
  includeLocationPin: boolean;
  selected: boolean;
}

export interface CopilotPaymentItem {
  appointmentId?: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  amount: number;
  currency: string;
  messageText: string;
  includePaypalLink: boolean;
  selected: boolean;
}

export interface CopilotPromotionItem {
  title: string;
  targetSegment: 'ALL' | 'FREQUENT' | 'INACTIVE_30D' | 'VIP';
  discountRuleId?: string;
  slotStart?: string;
  slotEnd?: string;
  messageTemplate: string;
  recipients: Array<{
    customerId: string;
    customerName: string;
    customerPhone: string;
    selected: boolean;
  }>;
  selected: boolean;
}

export interface CopilotBlockedAction {
  block: 'payments' | 'promotions';
  reason: string;
  requiredPlan: 'PRO';
}

export interface CopilotPlanPayload {
  summary: string;
  confirmations: CopilotConfirmationItem[];
  payments: CopilotPaymentItem[];
  promotions: CopilotPromotionItem[];
  blockedByPlan: CopilotBlockedAction[];
}

export interface CopilotToolCallRecord {
  name: string;
  args: Record<string, unknown>;
  resultSummary?: string;
}

export type ToolExecutorFn = (
  name: string,
  args: Record<string, unknown>,
) => Promise<unknown>;

export interface GeminiAgentRunResult {
  text: string;
  parsedJson: Record<string, unknown> | null;
  toolsCalled: CopilotToolCallRecord[];
  inputTokens: number;
  outputTokens: number;
  model: string;
}

export interface GeminiAgentRunOptions {
  tenantId: string;
  systemInstruction: string;
  userPrompt: string;
  toolDeclarations?: FunctionDeclaration[];
  executeTool?: ToolExecutorFn;
  responseMimeType?: string;
  incrementQuota?: boolean;
  planId?: string;
}

export interface WhatsAppInboundClassification {
  intent:
    | 'CONFIRM'
    | 'CANCEL'
    | 'RESCHEDULE'
    | 'COMPLAINT'
    | 'HUMAN_HANDOFF'
    | 'QUESTION'
    | 'OTHER';
  confidence: number;
  shouldEscalate: boolean;
  escalationReason: string | null;
  suggestedReply: string | null;
}
