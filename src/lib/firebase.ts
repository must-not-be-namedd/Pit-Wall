import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import fallbackConfig from '../../firebase-applet-config.json';

const env = import.meta.env ?? {};

const firebaseConfig = {
  projectId: env.VITE_FIREBASE_PROJECT_ID || fallbackConfig.projectId,
  appId: env.VITE_FIREBASE_APP_ID || fallbackConfig.appId,
  apiKey: env.VITE_FIREBASE_API_KEY || fallbackConfig.apiKey,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || fallbackConfig.authDomain,
  firestoreDatabaseId: env.VITE_FIREBASE_DATABASE_ID || fallbackConfig.firestoreDatabaseId,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || fallbackConfig.storageBucket,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || fallbackConfig.messagingSenderId,
};

const isPlaceholderConfig =
  !firebaseConfig.projectId || firebaseConfig.projectId.startsWith('YOUR_FIREBASE_');

export const app = initializeApp(firebaseConfig);

/**
 * Initialize Firestore with the configured database ID (or default).
 */
export const db =
  firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
    ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
    : getFirestore(app);

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId || '(default)';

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

export interface FirestoreConnectionCheck {
  online: boolean;
  latencyMs: number;
  detail: string;
}

/**
 * Validates live Firestore connectivity against the provisioned database.
 * Permission-denied on test/connection confirms the server was reached and rules are active.
 */
export async function testFirestoreConnection(): Promise<FirestoreConnectionCheck> {
  const start = Date.now();
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return {
      online: true,
      latencyMs: Date.now() - start,
      detail: `Connected to Firestore database ${FIRESTORE_DATABASE_ID}.`,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.toLowerCase().includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return {
        online: false,
        latencyMs: Date.now() - start,
        detail: 'Firestore client reported offline. Check network or Firebase configuration.',
      };
    }
    if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient')) {
      return {
        online: true,
        latencyMs: Date.now() - start,
        detail: `Connected to Firestore database ${FIRESTORE_DATABASE_ID} (security rules enforced).`,
      };
    }
    return {
      online: false,
      latencyMs: Date.now() - start,
      detail: msg,
    };
  }
}

// Startup connectivity verification when Firebase project is configured
if (!isPlaceholderConfig) {
  void testFirestoreConnection();
}
