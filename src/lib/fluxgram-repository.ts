import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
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

export type AccountStatus = 'connected' | 'paused' | 'disconnected';
export type ConnectionMethod = 'meta_oauth' | 'sandbox';
export type LeadStatus = 'active' | 'resolved' | 'archived';

export interface InstagramAccountRecord {
  id: string;
  ownerId: string;
  igBusinessAccountId: string;
  username: string;
  displayName: string;
  metaPageId: string;
  loginConfigId: string;
  connectionMethod: ConnectionMethod;
  webhookSubscribed: boolean;
  status: AccountStatus;
  messagesSentCount: number;
  leadsCapturedCount: number;
  activeConversationsCount: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface LeadRecord {
  id: string;
  ownerId: string;
  instagramAccountId: string;
  igScopedId: string;
  username: string;
  fullName: string;
  tags: string[];
  handoffToHuman: boolean;
  status: LeadStatus;
  lastMessagePreview: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface CreateInstagramAccountInput {
  igBusinessAccountId: string;
  username: string;
  displayName: string;
  metaPageId?: string;
  loginConfigId?: string;
  connectionMethod: ConnectionMethod;
  webhookSubscribed?: boolean;
}

export interface CreateLeadInput {
  instagramAccountId: string;
  igScopedId: string;
  username: string;
  fullName?: string;
  tags?: string[];
  lastMessagePreview: string;
  messagesSentDelta?: number;
}

const SAFE_ID_REGEX = /[^a-zA-Z0-9_-]/g;

function sanitizeId(raw: string, maxLen: number): string {
  const cleaned = raw.trim().replace(SAFE_ID_REGEX, '_').slice(0, maxLen);
  return cleaned || `id_${Date.now()}`;
}

function sanitizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').slice(0, 64) || 'conta_instagram';
}

function sanitizeTags(rawTags: string[] | undefined): string[] {
  if (!Array.isArray(rawTags)) return [];
  return rawTags
    .map((t) => t.trim().slice(0, 40))
    .filter((t) => t.length > 0)
    .slice(0, 10);
}

/**
 * Sincroniza o perfil do usuário autenticado na coleção privada `/users/{uid}`.
 */
export async function syncUserProfile(user: User): Promise<void> {
  const userRef = doc(db, 'users', user.uid);
  const path = `users/${user.uid}`;

  try {
    const snap = await getDoc(userRef);
    const safeEmail = (user.email || 'usuario@fluxgram.app').slice(0, 254);
    const safeName = (user.displayName || safeEmail.split('@')[0] || 'Operador').slice(0, 120);
    const safePhoto = (user.photoURL || '').slice(0, 500);

    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: safeEmail,
        displayName: safeName,
        photoUrl: safePhoto,
        role: 'owner',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        email: safeEmail,
        displayName: safeName,
        photoUrl: safePhoto,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeInstagramAccounts(
  ownerId: string,
  onData: (accounts: InstagramAccountRecord[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const path = 'instagramAccounts';
  const q = query(collection(db, path), where('ownerId', '==', ownerId), limit(25));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: InstagramAccountRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<InstagramAccountRecord, 'id'>),
      }));
      items.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    },
  );
}

export async function createInstagramAccount(
  ownerId: string,
  input: CreateInstagramAccountInput,
): Promise<string> {
  const safeIgId = sanitizeId(input.igBusinessAccountId, 64);
  const docId = sanitizeId(`ig_${ownerId.slice(0, 12)}_${safeIgId}`, 120);
  const path = `instagramAccounts/${docId}`;
  const docRef = doc(db, 'instagramAccounts', docId);

  const safeUsername = sanitizeUsername(input.username);
  const safeDisplayName = (input.displayName.trim().replace(/^@+/, '') || safeUsername).slice(
    0,
    120,
  );
  const safePageId = (input.metaPageId ?? '').trim().slice(0, 64);
  const safeConfigId = (input.loginConfigId ?? '').trim().slice(0, 64);

  try {
    const existingSnap = await getDoc(docRef);

    if (existingSnap.exists()) {
      await updateDoc(docRef, {
        username: safeUsername,
        displayName: safeDisplayName,
        loginConfigId: safeConfigId,
        webhookSubscribed: Boolean(input.webhookSubscribed),
        status: 'connected',
        updatedAt: serverTimestamp(),
      });
      return docId;
    }

    await setDoc(docRef, {
      ownerId,
      igBusinessAccountId: safeIgId,
      username: safeUsername,
      displayName: safeDisplayName,
      metaPageId: safePageId,
      loginConfigId: safeConfigId,
      connectionMethod: input.connectionMethod,
      webhookSubscribed: Boolean(input.webhookSubscribed),
      status: 'connected',
      messagesSentCount: 0,
      leadsCapturedCount: 0,
      activeConversationsCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateInstagramAccountSettings(
  accountId: string,
  patch: {
    status?: AccountStatus;
    webhookSubscribed?: boolean;
    displayName?: string;
    username?: string;
    loginConfigId?: string;
  },
): Promise<void> {
  const path = `instagramAccounts/${accountId}`;
  const docRef = doc(db, 'instagramAccounts', accountId);

  const sanitizedPatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (patch.status !== undefined) sanitizedPatch.status = patch.status;
  if (patch.webhookSubscribed !== undefined) {
    sanitizedPatch.webhookSubscribed = patch.webhookSubscribed;
  }
  if (patch.displayName !== undefined) {
    sanitizedPatch.displayName = patch.displayName.trim().slice(0, 120);
  }
  if (patch.username !== undefined) {
    sanitizedPatch.username = sanitizeUsername(patch.username);
  }
  if (patch.loginConfigId !== undefined) {
    sanitizedPatch.loginConfigId = patch.loginConfigId.trim().slice(0, 64);
  }

  try {
    await updateDoc(docRef, sanitizedPatch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteInstagramAccount(accountId: string): Promise<void> {
  const path = `instagramAccounts/${accountId}`;
  try {
    await deleteDoc(doc(db, 'instagramAccounts', accountId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeLeads(
  ownerId: string,
  onData: (leads: LeadRecord[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const path = 'leads';
  const q = query(collection(db, path), where('ownerId', '==', ownerId), limit(250));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: LeadRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<LeadRecord, 'id'>),
      }));
      items.sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    },
  );
}

export async function createLeadAndIncrementMetrics(
  ownerId: string,
  input: CreateLeadInput,
): Promise<string> {
  const safeLeadId = sanitizeId(
    `lead_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    120,
  );
  const leadPath = `leads/${safeLeadId}`;
  const accountPath = `instagramAccounts/${input.instagramAccountId}`;

  try {
    await setDoc(doc(db, 'leads', safeLeadId), {
      ownerId,
      instagramAccountId: input.instagramAccountId,
      igScopedId: sanitizeId(input.igScopedId, 64),
      username: sanitizeUsername(input.username),
      fullName: (input.fullName ?? '').trim().slice(0, 120),
      tags: sanitizeTags(input.tags),
      handoffToHuman: false,
      status: 'active',
      lastMessagePreview: input.lastMessagePreview.trim().slice(0, 500),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, leadPath);
  }

  try {
    await updateDoc(doc(db, 'instagramAccounts', input.instagramAccountId), {
      leadsCapturedCount: increment(1),
      messagesSentCount: increment(1),
      activeConversationsCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, accountPath);
  }

  return safeLeadId;
}

export async function upsertCapturedLeadAndIncrementMetrics(
  ownerId: string,
  input: CreateLeadInput,
): Promise<{ leadId: string; created: boolean }> {
  const safeScopedId = sanitizeId(input.igScopedId || input.username, 64);
  const safeLeadId = sanitizeId(`lead_${ownerId.slice(0, 10)}_${safeScopedId}`, 120);
  const leadPath = `leads/${safeLeadId}`;
  const leadRef = doc(db, 'leads', safeLeadId);
  const accountRef = doc(db, 'instagramAccounts', input.instagramAccountId);
  const incomingTags = sanitizeTags(input.tags);
  const msgDelta = Math.max(0, Math.min(20, Math.floor(input.messagesSentDelta ?? 0)));

  let created = false;

  try {
    const existingSnap = await getDoc(leadRef);

    if (!existingSnap.exists()) {
      await setDoc(leadRef, {
        ownerId,
        instagramAccountId: input.instagramAccountId,
        igScopedId: safeScopedId,
        username: sanitizeUsername(input.username),
        fullName: (input.fullName ?? '').trim().slice(0, 120),
        tags: incomingTags,
        handoffToHuman: false,
        status: 'active',
        lastMessagePreview: input.lastMessagePreview.trim().slice(0, 500) || '(interação)',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      created = true;
    } else {
      const existingData = existingSnap.data() as Omit<LeadRecord, 'id'>;
      if (existingData.status !== 'archived') {
        const mergedTags = sanitizeTags([...(existingData.tags ?? []), ...incomingTags]);
        const nextFullName =
          (input.fullName ?? '').trim().slice(0, 120) || existingData.fullName || '';
        const nextPreview =
          input.lastMessagePreview.trim().slice(0, 500) || existingData.lastMessagePreview || '';

        await updateDoc(leadRef, {
          fullName: nextFullName,
          tags: mergedTags,
          lastMessagePreview: nextPreview,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, leadPath);
  }

  try {
    if (created) {
      await updateDoc(accountRef, {
        leadsCapturedCount: increment(1),
        activeConversationsCount: increment(1),
        messagesSentCount: increment(msgDelta),
        updatedAt: serverTimestamp(),
      });
    } else if (msgDelta > 0) {
      await updateDoc(accountRef, {
        messagesSentCount: increment(msgDelta),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `instagramAccounts/${input.instagramAccountId}`);
  }

  return { leadId: safeLeadId, created };
}

export async function updateLeadState(
  leadId: string,
  handoffToHuman: boolean,
  status: LeadStatus,
): Promise<void> {
  const path = `leads/${leadId}`;
  try {
    await updateDoc(doc(db, 'leads', leadId), {
      handoffToHuman,
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
