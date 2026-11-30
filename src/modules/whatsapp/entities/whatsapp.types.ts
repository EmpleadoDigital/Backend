export type MetaErrorCategory =
  | 'TOKEN_EXPIRED'
  | 'WINDOW_24H_CLOSED'
  | 'INVALID_PHONE'
  | 'RATE_LIMITED'
  | 'TEMPLATE_ERROR'
  | 'GRAPH_API_ERROR';

export interface InteractiveReplyButton {
  id: string;
  title: string;
}

export interface SyncedWhatsAppTemplate {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
}

export interface MetaGraphErrorPayload {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
}

export interface MetaPhoneMetadata {
  id: string;
  displayPhoneNumber: string;
  verifiedName: string | null;
  qualityRating: string | null;
}

export interface MetaSendApiResponse {
  messaging_product?: string;
  contacts?: Array<{ input?: string; wa_id?: string }>;
  messages?: Array<{ id?: string; message_status?: string }>;
}

export interface MetaWebhookStatus {
  id?: string;
  status?: string;
  timestamp?: string;
  recipient_id?: string;
}

export interface MetaWebhookMessage {
  id?: string;
  from?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  interactive?: {
    type?: string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string };
  };
  button?: { payload?: string; text?: string };
  location?: {
    latitude?: number;
    longitude?: number;
    name?: string;
    address?: string;
  };
}

export interface MetaWebhookChangeValue {
  messaging_product?: string;
  metadata?: {
    display_phone_number?: string;
    phone_number_id?: string;
  };
  contacts?: Array<{
    wa_id?: string;
    profile?: { name?: string };
  }>;
  messages?: MetaWebhookMessage[];
  statuses?: MetaWebhookStatus[];
}

export interface MetaWebhookPayload {
  object?: string;
  entry?: Array<{
    id?: string;
    changes?: Array<{
      field?: string;
      value?: MetaWebhookChangeValue;
    }>;
  }>;
}

export interface InboundWhatsAppEvent {
  tenantId: string;
  conversationId: string;
  customerId: string;
  customerPhoneE164: string;
  messageLogId: string;
  metaMessageId: string;
  rawType: string;
  body: string;
  interactiveButtonId: string | null;
  receivedAt: Date;
}
