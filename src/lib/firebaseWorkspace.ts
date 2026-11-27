import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/documents.readonly',
] as const;

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const provider = new GoogleAuthProvider();
WORKSPACE_SCOPES.forEach((scope) => provider.addScope(scope));

// Strictly in-memory OAuth token cache (never persisted to localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function initFirebaseAuth(
  onUserChange: (user: User | null, accessToken: string | null) => void,
) {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      if (!isSigningIn && !cachedAccessToken) {
        onUserChange(user, null);
      } else {
        onUserChange(user, cachedAccessToken);
      }
    } else {
      cachedAccessToken = null;
      onUserChange(null, null);
    }
  });
}

export async function signInWithGoogleWorkspace(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    cachedAccessToken = credential?.accessToken ?? null;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function signOutGoogleWorkspace(): Promise<void> {
  cachedAccessToken = null;
  await signOut(auth);
}

export function getWorkspaceAccessToken(): string | null {
  return cachedAccessToken;
}

// ---------------------------------------------------------------------------
// Firestore Cloud Sync Operations (strictly aligned with firebase-blueprint.json)
// ---------------------------------------------------------------------------
function sanitizeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length > 0 ? cleaned : `rec_${Date.now()}`;
}

export async function ensureCloudUserProfile(
  user: User,
  themeMode: 'light' | 'dark',
): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const safeName = (user.displayName || user.email?.split('@')[0] || 'Jarvis Operator')
    .trim()
    .slice(0, 120);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName: safeName || 'Jarvis Operator',
        themeMode,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: safeName || 'Jarvis Operator',
        themeMode,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export interface CloudMemoryRecord {
  id: string;
  ownerId: string;
  recordType: 'preference' | 'conversation' | 'project' | 'task' | 'document';
  title: string;
  content: string;
  category: string;
  approved: boolean;
  status: 'active' | 'completed' | 'archived';
  tags: string[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export async function upsertCloudMemoryRecord(
  uid: string,
  input: {
    id: string;
    recordType: CloudMemoryRecord['recordType'];
    title: string;
    content: string;
    category: string;
    approved: boolean;
    status: CloudMemoryRecord['status'];
    tags?: string[];
  },
): Promise<void> {
  const itemId = sanitizeDocId(input.id);
  const path = `users/${uid}/memoryItems/${itemId}`;
  const ref = doc(db, 'users', uid, 'memoryItems', itemId);

  const safeTags = (input.tags ?? [])
    .map((t) => String(t).trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 10);

  const safePayload = {
    ownerId: uid,
    recordType: input.recordType,
    title: (input.title.trim() || 'Untitled').slice(0, 200),
    content: input.content.slice(0, 8000),
    category: (input.category.trim() || 'general').slice(0, 64),
    approved: Boolean(input.approved),
    status: input.status,
    tags: safeTags,
  };

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ...safePayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = existing.data();
      if (existingData?.status === 'archived') return;
      await updateDoc(ref, {
        title: safePayload.title,
        content: safePayload.content,
        category: safePayload.category,
        approved: safePayload.approved,
        status: safePayload.status,
        tags: safePayload.tags,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCloudMemoryRecord(uid: string, id: string): Promise<void> {
  const itemId = sanitizeDocId(id);
  const path = `users/${uid}/memoryItems/${itemId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'memoryItems', itemId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function subscribeCloudMemoryRecords(
  uid: string,
  onData: (records: CloudMemoryRecord[]) => void,
  onError?: (err: Error) => void,
) {
  const path = `users/${uid}/memoryItems`;
  const q = query(collection(db, 'users', uid, 'memoryItems'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: CloudMemoryRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<CloudMemoryRecord, 'id'>),
      }));
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function appendCloudSecurityAudit(
  uid: string,
  entry: {
    id: string;
    sourceAgent: string;
    action: string;
    outcome: 'allowed' | 'blocked' | 'approved' | 'denied' | 'cancelled';
    riskLevel: 'low' | 'medium' | 'high' | 'critical';
  },
): Promise<void> {
  const logId = sanitizeDocId(entry.id);
  const path = `users/${uid}/auditLogs/${logId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'auditLogs', logId), {
      ownerId: uid,
      sourceAgent: (entry.sourceAgent.trim() || 'Jarvis').slice(0, 64),
      action: (entry.action.trim() || 'Security check').slice(0, 300),
      outcome: entry.outcome,
      riskLevel: entry.riskLevel,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// ---------------------------------------------------------------------------
// Real Google Workspace API Clients (Client-Side Bearer Token)
// ---------------------------------------------------------------------------
export interface WorkspaceGmailItem {
  id: string;
  threadId: string;
  from: string;
  subject: string;
  date: string;
  snippet: string;
}

export interface WorkspaceCalendarEvent {
  id: string;
  summary: string;
  start: string;
  end: string;
  location?: string;
  htmlLink?: string;
}

export interface WorkspaceDriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  webViewLink?: string;
}

export async function fetchRecentGmailMessages(
  token: string,
  maxResults = 8,
): Promise<WorkspaceGmailItem[]> {
  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}&q=in:inbox`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!listRes.ok) {
    throw new Error(`Gmail API returned ${listRes.status}. Re-sign in with Google to refresh access.`);
  }
  const listData = (await listRes.json()) as { messages?: Array<{ id: string; threadId: string }> };
  const ids = (listData.messages ?? []).slice(0, maxResults);

  const hydrated = await Promise.all(
    ids.map(async (m) => {
      const msgRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!msgRes.ok) return null;
      const detail = await msgRes.json();
      const headers: Array<{ name: string; value: string }> = detail.payload?.headers ?? [];
      const getHeader = (name: string) =>
        headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';
      return {
        id: m.id,
        threadId: m.threadId,
        from: getHeader('From') || 'Unknown sender',
        subject: getHeader('Subject') || '(No subject)',
        date: getHeader('Date') || '',
        snippet: detail.snippet ?? '',
      } as WorkspaceGmailItem;
    }),
  );

  return hydrated.filter((item): item is WorkspaceGmailItem => item !== null);
}

export async function sendRealGmailMessage(
  token: string,
  params: { to: string; subject: string; body: string },
): Promise<{ id: string }> {
  const rawEmail = [
    `To: ${params.to}`,
    `Subject: ${params.subject}`,
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    params.body,
  ].join('\r\n');

  const encoded = btoa(unescape(encodeURIComponent(rawEmail)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: encoded }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gmail send failed (${res.status}): ${errText.slice(0, 140)}`);
  }
  return (await res.json()) as { id: string };
}

export async function fetchUpcomingCalendarEvents(
  token: string,
  maxResults = 8,
): Promise<WorkspaceCalendarEvent[]> {
  const nowIso = encodeURIComponent(new Date().toISOString());
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${nowIso}&singleEvents=true&orderBy=startTime&maxResults=${maxResults}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) {
    throw new Error(`Calendar API returned ${res.status}. Re-sign in with Google to refresh access.`);
  }
  const data = (await res.json()) as { items?: any[] };
  return (data.items ?? []).map((ev) => ({
    id: ev.id,
    summary: ev.summary || '(Untitled event)',
    start: ev.start?.dateTime || ev.start?.date || '',
    end: ev.end?.dateTime || ev.end?.date || '',
    location: ev.location,
    htmlLink: ev.htmlLink,
  }));
}

export async function createRealCalendarEvent(
  token: string,
  params: { summary: string; description?: string; startIso: string; endIso: string },
): Promise<WorkspaceCalendarEvent> {
  const res = await fetch(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: params.summary,
        description: params.description || 'Scheduled via Jarvis Assistant',
        start: { dateTime: params.startIso },
        end: { dateTime: params.endIso },
      }),
    },
  );
  if (!res.ok) {
    throw new Error(`Calendar event creation failed (${res.status}).`);
  }
  const ev = await res.json();
  return {
    id: ev.id,
    summary: ev.summary,
    start: ev.start?.dateTime || params.startIso,
    end: ev.end?.dateTime || params.endIso,
    htmlLink: ev.htmlLink,
  };
}

export async function fetchRecentDriveFiles(
  token: string,
  searchTerm = '',
  pageSize = 10,
): Promise<WorkspaceDriveFile[]> {
  const qParts = ['trashed = false'];
  if (searchTerm.trim()) {
    const escaped = searchTerm.trim().replace(/'/g, "\\'");
    qParts.push(`name contains '${escaped}'`);
  }
  const params = new URLSearchParams({
    pageSize: String(pageSize),
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink)',
    q: qParts.join(' and '),
  });

  const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Drive API returned ${res.status}. Re-sign in with Google to refresh access.`);
  }
  const data = (await res.json()) as { files?: WorkspaceDriveFile[] };
  return data.files ?? [];
}

export async function fetchGoogleDocText(token: string, documentId: string): Promise<{
  title: string;
  text: string;
}> {
  const res = await fetch(`https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Google Docs API returned ${res.status}.`);
  }
  const docData = await res.json();
  const paragraphs: string[] = [];
  for (const elem of docData.body?.content ?? []) {
    if (elem.paragraph?.elements) {
      const line = elem.paragraph.elements
        .map((e: any) => e.textRun?.content ?? '')
        .join('')
        .trim();
      if (line) paragraphs.push(line);
    }
  }
  return {
    title: docData.title || 'Google Doc',
    text: paragraphs.join('\n\n'),
  };
}
