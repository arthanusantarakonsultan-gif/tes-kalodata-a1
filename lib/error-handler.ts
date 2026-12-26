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
    userId?: string;
    email?: string | null;
    emailVerified?: boolean;
  };
}

export function formatFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  authUser?: { uid?: string; email?: string | null; emailVerified?: boolean } | null
): FirestoreErrorInfo {
  const errMsg = error instanceof Error ? error.message : String(error);
  return {
    error: errMsg,
    operationType,
    path,
    authInfo: {
      userId: authUser?.uid,
      email: authUser?.email ?? null,
      emailVerified: authUser?.emailVerified,
    },
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  authUser?: { uid?: string; email?: string | null; emailVerified?: boolean } | null
): never {
  const info = formatFirestoreError(error, operationType, path, authUser);
  console.error(JSON.stringify({ level: 'error', scope: 'firestore', ...info }));
  throw new Error(JSON.stringify(info));
}

export function isQuotaExceededError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes('Quota exceeded') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('Free daily')
  );
}

export function logStructured(
  level: 'info' | 'warn' | 'error',
  scope: string,
  message: string,
  meta?: Record<string, unknown>
): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    scope,
    message,
    ...(meta ?? {}),
  };
  if (level === 'error') console.error(JSON.stringify(entry));
  else if (level === 'warn') console.warn(JSON.stringify(entry));
  else console.log(JSON.stringify(entry));
}
