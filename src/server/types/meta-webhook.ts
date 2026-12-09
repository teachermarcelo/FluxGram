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
  reply_to?: {
    mid?: string;
    story?: {
      url?: string;
      id?: string;
    };
  };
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

export interface MetaCommentChangeValue {
  id?: string;
  text?: string;
  from?: {
    id?: string;
    username?: string;
  };
  media?: {
    id?: string;
    media_product_type?: string;
  };
  parent_id?: string;
}

export interface MetaWebhookChange {
  field: string;
  value?: MetaCommentChangeValue;
}

export interface MetaWebhookEntry {
  id: string;
  time: number;
  messaging?: MetaMessagingEvent[];
  changes?: MetaWebhookChange[];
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
  isStoryReply?: boolean;
  isStoryMention?: boolean;
  storyId?: string;
  storyUrl?: string;
  receivedAt: string;
  source: 'live_meta' | 'webhook_lab';
}

export interface NormalizedIncomingComment {
  commentId: string;
  instagramAccountId: string;
  mediaId: string;
  senderId: string;
  senderUsername: string;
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
  normalizedComments?: NormalizedIncomingComment[];
  automationOutcome?: string;
  rawPayload: unknown;
}
