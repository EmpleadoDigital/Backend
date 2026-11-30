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
