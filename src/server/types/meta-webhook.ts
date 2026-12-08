export interface MetaMessagingParticipant {
  id: string;
}

export interface MetaMessageAttachment {
  type: 'image' | 'video' | 'audio' | 'file' | 'share' | 'story_mention' | 'reel';
  payload: {
    url?: string;
    title?: string;
    reel_video_id?: string;
  };
}

export interface MetaIncomingMessage {
  mid: string;
  text?: string;
  is_echo?: boolean;
  is_deleted?: boolean;
  is_unsupported?: boolean;
  attachments?: MetaMessageAttachment[];
  quick_reply?: {
    payload: string;
  };
}

export interface MetaMessagingEvent {
  sender: MetaMessagingParticipant;
  recipient: MetaMessagingParticipant;
  timestamp: number;
  message?: MetaIncomingMessage;
  postback?: {
    mid: string;
    title: string;
    payload: string;
  };
}

export interface MetaWebhookEntry {
  id: string;
  time: number;
  messaging?: MetaMessagingEvent[];
}

export interface MetaInstagramWebhookPayload {
  object: 'instagram' | string;
  entry?: MetaWebhookEntry[];
}

export interface NormalizedIncomingDM {
  messageId: string;
  instagramAccountId: string;
  senderIgsid: string;
  recipientIgsid: string;
  text: string;
  receivedAt: string;
  source: 'live_meta' | 'webhook_lab';
}

export type WebhookLogStatus =
  | 'processed'
  | 'ignored_echo'
  | 'ignored_duplicate'
  | 'ignored_non_text'
  | 'rejected_signature'
  | 'challenge_verified'
  | 'challenge_rejected';

export interface WebhookAuditEvent {
  id: string;
  method: 'GET' | 'POST';
  path: string;
  httpStatus: number;
  status: WebhookLogStatus;
  summary: string;
  signatureValid?: boolean;
  receivedAt: string;
  normalizedMessages: NormalizedIncomingDM[];
  rawPayload: unknown;
}
