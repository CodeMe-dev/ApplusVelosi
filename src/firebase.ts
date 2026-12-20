import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

function createCachedFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    // Fallback for restricted/incognito contexts or already-initialized instances
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

// CRITICAL: Pass firestoreDatabaseId from firebase-applet-config.json
export const db = createCachedFirestore();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const BOOTSTRAP_SUPER_ADMIN_EMAIL = 'ojingpeteros@gmail.com';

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
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFriendlyFirestoreError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const quotaMessage = `Daily Firestore read quota exceeded. Data will load again once the quota resets (midnight Pacific) or after upgrading the database in Firebase Console: https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIREBASE_DATABASE_ID}/data?openUpgradeDialog=true`;

  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed.error === 'string') {
      const lower = parsed.error.toLowerCase();
      if (
        lower.includes('quota exceeded') ||
        lower.includes('quota limit exceeded') ||
        lower.includes('resource-exhausted')
      ) {
        return quotaMessage;
      }
      if (lower.includes('permission') || lower.includes('insufficient')) {
        return 'Unable to complete this action due to access restrictions. Please verify your account permissions and try again.';
      }
      if (lower.includes('offline') || lower.includes('network') || lower.includes('unavailable')) {
        return 'Unable to reach the server right now. Please check your connection and try again.';
      }
      return 'Unable to save your changes right now. Please try again or contact your administrator.';
    }
  } catch {
    // Plain error message
  }

  const lowerRaw = raw.toLowerCase();
  if (
    lowerRaw.includes('quota exceeded') ||
    lowerRaw.includes('quota limit exceeded') ||
    lowerRaw.includes('resource-exhausted')
  ) {
    return quotaMessage;
  }
  if (lowerRaw.includes('missing or insufficient permissions') || lowerRaw.includes('permission_denied') || lowerRaw.includes('permission denied')) {
    return 'Unable to complete this action due to access restrictions. Please verify your account permissions and try again.';
  }
  if (lowerRaw.includes('firestore') || /\/[a-z_]+\/[a-zA-Z0-9_-]+/.test(raw)) {
    return 'Unable to complete this request right now. Please try again or contact your administrator.';
  }
  return raw;
}

export async function testConnection(): Promise<{ ok: boolean; message?: string }> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true };
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return {
        ok: false,
        message: 'Unable to connect to Cloud Firestore (client offline). Check Firebase configuration.',
      };
    }
    // Permission error on test doc when unauthenticated still proves server connectivity
    return { ok: true };
  }
}
