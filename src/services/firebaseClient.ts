import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
] as const;

const app = initializeApp(firebaseConfig);
const firestoreDatabaseId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
export const db = firestoreDatabaseId
  ? getFirestore(app, firestoreDatabaseId)
  : getFirestore(app);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
for (const scope of GMAIL_SCOPES) {
  googleProvider.addScope(scope);
}

let cachedGmailAccessToken: string | null = null;
let isSigningIn = false;
const tokenListeners = new Set<(token: string | null) => void>();

function notifyTokenChange() {
  for (const listener of tokenListeners) {
    listener(cachedGmailAccessToken);
  }
}

export function getCachedGmailAccessToken(): string | null {
  return cachedGmailAccessToken;
}

export function clearCachedGmailAccessToken(): void {
  if (cachedGmailAccessToken !== null) {
    cachedGmailAccessToken = null;
    notifyTokenChange();
  }
}

export function subscribeGmailTokenChange(listener: (token: string | null) => void): () => void {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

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
  path: string | null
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
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

export async function signInWithGoogleForGmail(): Promise<{ user: User; accessToken: string }> {
  isSigningIn = true;
  try {
    const res = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(res);
    if (!credential?.accessToken) {
      throw new Error('Autorisation Gmail non obtenue lors de la connexion Google.');
    }
    cachedGmailAccessToken = credential.accessToken;
    notifyTokenChange();
    return { user: res.user, accessToken: cachedGmailAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function signInWithGooglePopup(): Promise<User> {
  isSigningIn = true;
  try {
    const res = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(res);
    cachedGmailAccessToken = credential?.accessToken ?? null;
    notifyTokenChange();
    return res.user;
  } finally {
    isSigningIn = false;
  }
}

export function initGmailAuthWatcher(): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user && !isSigningIn) {
      clearCachedGmailAccessToken();
    }
  });
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
  clearCachedGmailAccessToken();
}

export { onAuthStateChanged, type User };

function sanitizeForFirestore<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export async function syncWorkspaceSnapshot(uid: string, label: string, exercice: number) {
  const wsPath = `workspaces/${uid}`;
  const wsRef = doc(db, 'workspaces', uid);
  const safeName = (label || 'Espace ApproFlow').trim().slice(0, 120) || 'Espace ApproFlow';
  try {
    const snap = await getDoc(wsRef);
    if (!snap.exists()) {
      await setDoc(wsRef, {
        ownerUid: uid,
        name: safeName,
        exercice,
        seeded: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(wsRef, {
        name: safeName,
        exercice,
        seeded: true,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, wsPath);
  }
}

export async function persistDomainRecord(
  uid: string,
  recordKey: string,
  kind: string,
  statut: string,
  version: number,
  payload: Record<string, unknown>
) {
  const safeId = `${kind}_${recordKey}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const path = `workspaces/${uid}/domain_records/${safeId}`;
  const ref = doc(db, 'workspaces', uid, 'domain_records', safeId);
  const cleanPayload = sanitizeForFirestore(payload);
  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        ownerUid: uid,
        kind,
        recordKey,
        statut,
        version,
        payload: cleanPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        statut,
        version,
        payload: cleanPayload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadDomainRecord(uid: string, kind: string, recordKey: string) {
  const safeId = `${kind}_${recordKey}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const path = `workspaces/${uid}/domain_records/${safeId}`;
  try {
    const snap = await getDoc(doc(db, 'workspaces', uid, 'domain_records', safeId));
    return snap.exists() ? snap.data() : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}
