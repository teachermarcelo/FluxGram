import {
  collection,
  deleteDoc,
  doc,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase.ts';

export type ResponseStyle = 'precise' | 'balanced' | 'creative';
export type ReplyLength = 'short' | 'medium' | 'detailed';
export type TriggerType = 'dm_keyword' | 'comment_keyword' | 'first_message' | 'story_reply';
export type StepActionType =
  | 'reply_comment'
  | 'send_text'
  | 'send_button_link'
  | 'save_crm'
  | 'ai_agent';

export interface AiAgentRecord {
  id: string;
  ownerId: string;
  name: string;
  persona: string;
  responseStyle: ResponseStyle;
  maxReplyLength: ReplyLength;
  fallbackMessage: string;
  isActive: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface WorkflowStep {
  id: string;
  type: StepActionType;
  label: string;
  content: string;
  buttonLabel: string;
  buttonUrl: string;
  crmTag: string;
  aiAgentId: string;
}

export type TargetPostScope = 'any' | 'specific';

export interface WorkflowRecord {
  id: string;
  ownerId: string;
  instagramAccountId: string;
  name: string;
  triggerType: TriggerType;
  triggerKeywords: string[];
  targetPostScope?: TargetPostScope;
  targetPostId?: string;
  targetPostCaption?: string;
  targetPostPermalink?: string;
  steps: WorkflowStep[];
  isActive: boolean;
  executionsCount: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SaveAiAgentInput {
  id?: string;
  name: string;
  persona: string;
  responseStyle: ResponseStyle;
  maxReplyLength: ReplyLength;
  fallbackMessage: string;
  isActive: boolean;
}

export interface SaveWorkflowInput {
  id?: string;
  instagramAccountId: string;
  name: string;
  triggerType: TriggerType;
  triggerKeywords: string[];
  targetPostScope?: TargetPostScope;
  targetPostId?: string;
  targetPostCaption?: string;
  targetPostPermalink?: string;
  steps: WorkflowStep[];
  isActive: boolean;
}

const SAFE_ID_REGEX = /[^a-zA-Z0-9_-]/g;

function makeSafeId(prefix: string): string {
  const raw = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return raw.replace(SAFE_ID_REGEX, '_').slice(0, 120);
}

function sanitizeSafeUrl(raw: string): string {
  const trimmed = raw.trim().slice(0, 500);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 500);
    }
    return '';
  } catch {
    return '';
  }
}

function sanitizeKeywords(rawKeywords: string[]): string[] {
  return rawKeywords
    .map((kw) => kw.trim().slice(0, 60))
    .filter((kw) => kw.length > 0)
    .slice(0, 10);
}

function sanitizeSteps(steps: WorkflowStep[]): WorkflowStep[] {
  const normalized = steps.slice(0, 8).map((step, index) => ({
    id: (step.id || `step_${index + 1}`).replace(SAFE_ID_REGEX, '_').slice(0, 64),
    type: step.type,
    label: (step.label || `Ação ${index + 1}`).trim().slice(0, 120),
    content: (step.content || '').trim().slice(0, 2000),
    buttonLabel: (step.buttonLabel || '').trim().slice(0, 80),
    buttonUrl: sanitizeSafeUrl(step.buttonUrl || ''),
    crmTag: (step.crmTag || '').trim().slice(0, 40),
    aiAgentId: (step.aiAgentId || '').trim().slice(0, 128),
  }));

  if (normalized.length === 0) {
    return [
      {
        id: 'step_1',
        type: 'send_text',
        label: 'Enviar mensagem',
        content: 'Olá! Como posso ajudar hoje?',
        buttonLabel: '',
        buttonUrl: '',
        crmTag: '',
        aiAgentId: '',
      },
    ];
  }

  return normalized;
}

export function subscribeAiAgents(
  ownerId: string,
  onData: (agents: AiAgentRecord[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const path = 'aiAgents';
  const q = query(collection(db, path), where('ownerId', '==', ownerId), limit(25));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: AiAgentRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AiAgentRecord, 'id'>),
      }));
      items.sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    },
  );
}

export async function saveAiAgent(ownerId: string, input: SaveAiAgentInput): Promise<string> {
  const safeName = (input.name.trim() || 'Agente Comercial').slice(0, 120);
  const safePersona = (
    input.persona.trim() || 'Você é um assistente prestativo de atendimento no Instagram Direct.'
  ).slice(0, 4000);
  const safeFallback = (
    input.fallbackMessage.trim() || 'Um instante, vou chamar nossa equipe para te ajudar.'
  ).slice(0, 500);

  if (input.id) {
    const path = `aiAgents/${input.id}`;
    try {
      await updateDoc(doc(db, 'aiAgents', input.id), {
        name: safeName,
        persona: safePersona,
        responseStyle: input.responseStyle,
        maxReplyLength: input.maxReplyLength,
        fallbackMessage: safeFallback,
        isActive: input.isActive,
        updatedAt: serverTimestamp(),
      });
      return input.id;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  const newId = makeSafeId('agent');
  const path = `aiAgents/${newId}`;
  try {
    await setDoc(doc(db, 'aiAgents', newId), {
      ownerId,
      name: safeName,
      persona: safePersona,
      responseStyle: input.responseStyle,
      maxReplyLength: input.maxReplyLength,
      fallbackMessage: safeFallback,
      isActive: input.isActive,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return newId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteAiAgent(agentId: string): Promise<void> {
  const path = `aiAgents/${agentId}`;
  try {
    await deleteDoc(doc(db, 'aiAgents', agentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeWorkflows(
  ownerId: string,
  onData: (workflows: WorkflowRecord[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const path = 'workflows';
  const q = query(collection(db, path), where('ownerId', '==', ownerId), limit(500));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: WorkflowRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<WorkflowRecord, 'id'>),
      }));
      items.sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    },
  );
}

export async function saveWorkflow(ownerId: string, input: SaveWorkflowInput): Promise<string> {
  const safeName = (input.name.trim() || 'Novo Fluxo').slice(0, 120);
  const safeAccountId = input.instagramAccountId.trim().slice(0, 128);
  const safeKeywords = sanitizeKeywords(input.triggerKeywords);
  const safeSteps = sanitizeSteps(input.steps);
  const safePostScope: TargetPostScope =
    input.targetPostScope === 'specific' ? 'specific' : 'any';
  const safePostId =
    safePostScope === 'specific' ? (input.targetPostId || '').trim().slice(0, 128) : '';
  const safePostCaption =
    safePostScope === 'specific' ? (input.targetPostCaption || '').trim().slice(0, 240) : '';
  const safePostPermalink =
    safePostScope === 'specific' ? sanitizeSafeUrl(input.targetPostPermalink || '') : '';

  if (input.id) {
    const path = `workflows/${input.id}`;
    try {
      await updateDoc(doc(db, 'workflows', input.id), {
        instagramAccountId: safeAccountId,
        name: safeName,
        triggerType: input.triggerType,
        triggerKeywords: safeKeywords,
        targetPostScope: safePostScope,
        targetPostId: safePostId,
        targetPostCaption: safePostCaption,
        targetPostPermalink: safePostPermalink,
        steps: safeSteps,
        isActive: input.isActive,
        updatedAt: serverTimestamp(),
      });
      return input.id;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  const newId = makeSafeId('flow');
  const path = `workflows/${newId}`;
  try {
    await setDoc(doc(db, 'workflows', newId), {
      ownerId,
      instagramAccountId: safeAccountId,
      name: safeName,
      triggerType: input.triggerType,
      triggerKeywords: safeKeywords,
      targetPostScope: safePostScope,
      targetPostId: safePostId,
      targetPostCaption: safePostCaption,
      targetPostPermalink: safePostPermalink,
      steps: safeSteps,
      isActive: input.isActive,
      executionsCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return newId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleWorkflowActive(workflowId: string, isActive: boolean): Promise<void> {
  const path = `workflows/${workflowId}`;
  try {
    await updateDoc(doc(db, 'workflows', workflowId), {
      isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function incrementWorkflowExecutions(workflowId: string): Promise<void> {
  const path = `workflows/${workflowId}`;
  try {
    await updateDoc(doc(db, 'workflows', workflowId), {
      executionsCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWorkflow(workflowId: string): Promise<void> {
  const path = `workflows/${workflowId}`;
  try {
    await deleteDoc(doc(db, 'workflows', workflowId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
