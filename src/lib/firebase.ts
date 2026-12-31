import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  setLogLevel,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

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
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let connectionTested = false;

export function isFirebaseEnvironmentSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const proto = window.location.protocol;
  return proto === 'http:' || proto === 'https:' || proto === 'capacitor:' || proto === 'ionic:';
}

export function getFirebaseInstances(): {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
} {
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  }
  if (!cachedAuth) {
    cachedAuth = getAuth(cachedApp);
  }
  if (!cachedDb) {
    try {
      cachedDb = initializeFirestore(
        cachedApp,
        {
          experimentalForceLongPolling: true,
          ignoreUndefinedProperties: true,
        },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      cachedDb = getFirestore(cachedApp, firebaseConfig.firestoreDatabaseId);
    }
  }
  return { app: cachedApp, auth: cachedAuth, db: cachedDb };
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  let currentUser: User | null = null;
  try {
    currentUser = getFirebaseInstances().auth.currentUser;
  } catch {
    currentUser = null;
  }

  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };

  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  if (connectionTested) return true;
  connectionTested = true;
  if (!isFirebaseEnvironmentSupported()) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  try {
    setLogLevel('silent');
    const { db } = getFirebaseInstances();
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline') || msg.includes('unavailable')) {
      console.warn('Firestore offline: working in local-first mode.');
    }
    return false;
  } finally {
    setLogLevel('error');
  }
}

export async function signInWithGooglePopup(): Promise<User> {
  if (!isFirebaseEnvironmentSupported()) {
    throw new Error('المزامنة السحابية غير متاحة عند فتح الملف محلياً بوضع file://');
  }
  const { auth } = getFirebaseInstances();
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    const canRedirect = typeof window !== 'undefined' && window.self === window.top;
    if (
      canRedirect &&
      (code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment')
    ) {
      await signInWithRedirect(auth, googleProvider);
      throw new Error('جاري التحويل لإكمال تسجيل الدخول بحساب Google...');
    }
    throw err;
  }
}

export async function signOutFirebase(): Promise<void> {
  try {
    const { auth } = getFirebaseInstances();
    await signOut(auth);
  } catch {
    // Ignore sign-out errors offline
  }
}

export function subscribeFirebaseAuth(callback: (user: User | null) => void): () => void {
  if (!isFirebaseEnvironmentSupported()) {
    callback(null);
    return () => {};
  }
  try {
    const { auth } = getFirebaseInstances();
    void getRedirectResult(auth).catch(() => {
      // Ignore redirect errors if none pending
    });
    return onAuthStateChanged(auth, callback);
  } catch {
    callback(null);
    return () => {};
  }
}
