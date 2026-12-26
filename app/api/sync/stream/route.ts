import { NextRequest } from 'next/server';
import { authenticateRequestAsync } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import {
  COLLECTIONS,
  SYSTEM_META_DOC_ID,
  validateActiveMemberByUid,
} from '@/lib/firestore-store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const HEARTBEAT_MS = 20_000;

/**
 * Multi-instance realtime SSE stream backed by server-side Firestore onSnapshot listeners.
 * - Tidak bergantung pada EventEmitter lokal atau PG LISTEN/NOTIFY.
 * - Langsung memutus sesi member jika lisensi dicabut / tokenVersion berubah.
 * - Membersihkan semua listener saat koneksi klien terputus.
 */
export async function GET(req: NextRequest) {
  const auth = await authenticateRequestAsync(req);
  if (!auth.ok) return auth.response;

  const encoder = new TextEncoder();
  const uid = auth.caller.uid;
  const role = auth.session.role;
  const db = getAdminDb();

  let cleanupFn: (() => void) | null = null;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const sendEvent = (eventName: string, payload: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`)
          );
        } catch {
          closed = true;
        }
      };

      const closeStream = () => {
        if (closed) return;
        closed = true;
        cleanupFn?.();
        try {
          controller.close();
        } catch {
          // ignore
        }
      };

      let initialMetaSent = false;
      let lastSyncVersion = 0;

      // 1) Listener perubahan katalog, kategori, thumbnail, request, dan pengaturan (system/meta)
      const unsubMeta = db
        .collection(COLLECTIONS.system)
        .doc(SYSTEM_META_DOC_ID)
        .onSnapshot(
          (snap) => {
            const data = (snap.data() ?? {}) as {
              syncVersion?: number;
              updatedAt?: string;
              lastScope?: string;
              lastEventType?: string;
              lastTargetId?: string | null;
              lastUserId?: string | null;
            };
            const syncVersion = Number(data.syncVersion ?? 1);
            const timestamp =
              typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString();

            if (!initialMetaSent) {
              initialMetaSent = true;
              lastSyncVersion = syncVersion;
              sendEvent('connected', {
                syncVersion,
                updatedAt: timestamp,
                mode: 'firestore-onSnapshot',
              });
              return;
            }

            if (syncVersion <= lastSyncVersion) return;
            lastSyncVersion = syncVersion;

            const eventType = data.lastEventType ?? 'catalog_updated';
            const scope = data.lastScope ?? 'all';
            const targetUserId = data.lastUserId ?? null;

            if (eventType === 'session_invalidated' && role === 'member' && targetUserId === uid) {
              sendEvent('session_invalidated', {
                reason: 'Akses lisensi Anda telah dicabut atau Secret Key diganti oleh Admin.',
                timestamp,
              });
              closeStream();
              return;
            }

            if (eventType === 'request_updated') {
              if (role !== 'admin' && targetUserId && targetUserId !== uid) return;
              sendEvent('request_updated', {
                type: 'request_updated',
                scope: 'requests',
                syncVersion,
                ids: data.lastTargetId ? [data.lastTargetId] : [],
                timestamp,
              });
              return;
            }

            if (eventType === 'admin_updated') {
              if (role !== 'admin') {
                // Settings update (mis. kuota harian) tetap relevan untuk member
                if (scope === 'settings') {
                  sendEvent('settings_updated', {
                    type: 'settings_updated',
                    scope: 'settings',
                    syncVersion,
                    timestamp,
                  });
                }
                return;
              }
              sendEvent('admin_updated', {
                type: 'admin_updated',
                scope,
                syncVersion,
                ids: data.lastTargetId ? [data.lastTargetId] : [],
                timestamp,
              });
              return;
            }

            sendEvent('catalog_updated', {
              type: 'catalog_updated',
              scope,
              syncVersion,
              ids: data.lastTargetId ? [data.lastTargetId] : [],
              timestamp,
            });
          },
          () => {
            sendEvent('sync_error', {
              message: 'Koneksi listener realtime terputus sementara. Mencoba menyambung ulang…',
              timestamp: new Date().toISOString(),
            });
          }
        );

      // 2) Listener profil user agar pencabutan lisensi / perubahan koleksi langsung terasa
      let unsubUser: (() => void) | null = null;
      if (role === 'member') {
        unsubUser = db
          .collection(COLLECTIONS.users)
          .doc(uid)
          .onSnapshot(
            () => {
              void validateActiveMemberByUid(uid).then((check) => {
                if (!check.valid) {
                  sendEvent('session_invalidated', {
                    code: check.code,
                    reason: check.reason,
                    timestamp: new Date().toISOString(),
                  });
                  closeStream();
                }
              });
            },
            () => {
              // Ignore transient snapshot error
            }
          );
      }

      const keepAlive = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`: keepalive ${Date.now()}\n\n`));
        } catch {
          closeStream();
        }
      }, HEARTBEAT_MS);

      cleanupFn = () => {
        clearInterval(keepAlive);
        unsubMeta();
        unsubUser?.();
        unsubUser = null;
      };

      req.signal.addEventListener('abort', closeStream);
    },
    cancel() {
      closed = true;
      cleanupFn?.();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
