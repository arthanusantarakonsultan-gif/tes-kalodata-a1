'use client';

import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '@/firebase-applet-config.json';

function initClientApp(): FirebaseApp {
  return getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

export function getFirebaseClientApp(): FirebaseApp {
  if (!cachedApp) {
    cachedApp = initClientApp();
  }
  return cachedApp;
}

export function getFirebaseClientAuth(): Auth {
  if (!cachedAuth) {
    cachedAuth = getAuth(getFirebaseClientApp());
    // Persist Firebase Auth session cleanly via browserLocalPersistence (managed by SDK)
    void setPersistence(cachedAuth, browserLocalPersistence).catch(() => {
      // Ignore if running in restricted context
    });
  }
  return cachedAuth;
}

export function getFirebaseClientDb(): Firestore {
  if (!cachedDb) {
    const databaseId = firebaseConfig.firestoreDatabaseId;
    cachedDb =
      databaseId && databaseId !== '(default)'
        ? getFirestore(getFirebaseClientApp(), databaseId)
        : getFirestore(getFirebaseClientApp());
  }
  return cachedDb;
}

export function createGoogleAuthProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

export function isFirebaseClientConfigured(): boolean {
  return Boolean(
    firebaseConfig.projectId &&
      firebaseConfig.apiKey &&
      firebaseConfig.projectId !== 'remixed-project-id'
  );
}

export async function testFirestoreClientConnection(): Promise<{
  ok: boolean;
  offline?: boolean;
  error?: string;
}> {
  try {
    const db = getFirebaseClientDb();
    await getDocFromServer(doc(db, 'system', 'connection'));
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const offline = message.includes('client is offline');
    return { ok: false, offline, error: message };
  }
}
