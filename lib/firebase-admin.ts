import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import firebaseConfig from '@/firebase-applet-config.json';

function resolveProjectId(): string {
  return (
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
    firebaseConfig.projectId
  );
}

export function getFirestoreDatabaseId(): string | null {
  const configured =
    process.env.FIRESTORE_DATABASE_ID?.trim() ||
    firebaseConfig.firestoreDatabaseId ||
    '';
  if (!configured || configured === '(default)' || configured === 'remixed-firestore-database-id') {
    return null;
  }
  return configured;
}

export function isFirebaseAdminConfigured(): boolean {
  const pid = resolveProjectId();
  return Boolean(pid && pid !== 'remixed-project-id');
}

declare global {
  var __larisdataAdminApp: App | undefined;
  var __larisdataAdminDb: Firestore | undefined;
  var __larisdataAdminAuth: Auth | undefined;
}

export function getAdminApp(): App {
  if (globalThis.__larisdataAdminApp) return globalThis.__larisdataAdminApp;
  const projectId = resolveProjectId();
  if (!projectId || projectId === 'remixed-project-id') {
    throw new Error('Firebase Project ID belum dikonfigurasi.');
  }
  const app = getApps().length > 0 ? getApp() : initializeApp({ projectId });
  globalThis.__larisdataAdminApp = app;
  return app;
}

export function getAdminAuth(): Auth {
  if (!globalThis.__larisdataAdminAuth) {
    globalThis.__larisdataAdminAuth = getAuth(getAdminApp());
  }
  return globalThis.__larisdataAdminAuth;
}

export function getAdminDb(): Firestore {
  if (!globalThis.__larisdataAdminDb) {
    const app = getAdminApp();
    const databaseId = getFirestoreDatabaseId();
    globalThis.__larisdataAdminDb = databaseId
      ? getFirestore(app, databaseId)
      : getFirestore(app);
  }
  return globalThis.__larisdataAdminDb;
}

export async function verifyFirebaseBearerToken(
  token: string,
  checkRevoked = true
): Promise<DecodedIdToken> {
  if (!token || !token.trim()) {
    throw new Error('ID token kosong.');
  }
  return getAdminAuth().verifyIdToken(token.trim(), checkRevoked);
}
