import { NextRequest, NextResponse } from 'next/server';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import {
  getAdminCountsFs,
  listImportHistoryFs,
  listLicensesPaginated,
  listSyncLogsFs,
} from '@/lib/firestore-store';
import { getThumbnailDriver, getThumbnailStorageWarning } from '@/lib/thumbnails';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const sp = req.nextUrl.searchParams;
  const pageSize = Math.max(1, Math.min(100, Number(sp.get('pageSize') ?? '25') || 25));
  const cursor = sp.get('cursor') || null;
  const search = sp.get('search') ?? undefined;
  const statusParam = sp.get('status');
  const status =
    statusParam === 'active' || statusParam === 'revoked' || statusParam === 'expired'
      ? statusParam
      : 'all';

  const [counts, usersRes, syncLogs, importHistory] = await Promise.all([
    getAdminCountsFs(),
    listLicensesPaginated({ pageSize, cursor, status, search }),
    listSyncLogsFs(30),
    listImportHistoryFs(20),
  ]);

  return NextResponse.json(
    {
      ok: true,
      counts,
      users: usersRes.items,
      usersPagination: {
        nextCursor: usersRes.nextCursor,
        hasMore: usersRes.hasMore,
        pageSize: usersRes.pageSize,
      },
      syncLogs,
      importHistory,
      storage: {
        backend: 'firestore',
        thumbnailDriver: getThumbnailDriver(),
        thumbnailWarning: getThumbnailStorageWarning(),
      },
      syncVersion: counts.syncVersion,
      updatedAt: counts.updatedAt,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
