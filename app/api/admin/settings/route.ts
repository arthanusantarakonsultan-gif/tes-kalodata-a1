import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import {
  getSystemMeta,
  setDailyRequestLimitFs,
  updateSystemSettingsFs,
} from '@/lib/firestore-store';

export const dynamic = 'force-dynamic';

const SettingsSchema = z.object({
  dailyProductRequestLimit: z.coerce.number().int().min(1).max(200).optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const meta = await getSystemMeta();
  return NextResponse.json(
    {
      ok: true,
      dailyProductRequestLimit: meta.dailyProductRequestLimit,
      settings: meta.settings,
      syncVersion: meta.syncVersion,
      updatedAt: meta.updatedAt,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Payload JSON tidak valid.' }, { status: 400 });
  }

  const parsed = SettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? 'Pengaturan tidak valid.' },
      { status: 400 }
    );
  }

  if (parsed.data.settings) {
    const meta = await updateSystemSettingsFs(
      {
        ...parsed.data.settings,
        ...(parsed.data.dailyProductRequestLimit
          ? { dailyProductRequestLimit: parsed.data.dailyProductRequestLimit }
          : {}),
      },
      auth.caller.email
    );
    return NextResponse.json({ ok: true, ...meta });
  }

  if (typeof parsed.data.dailyProductRequestLimit === 'number') {
    const limit = await setDailyRequestLimitFs(
      parsed.data.dailyProductRequestLimit,
      auth.caller.email
    );
    return NextResponse.json({ ok: true, dailyProductRequestLimit: limit });
  }

  const meta = await getSystemMeta();
  return NextResponse.json({ ok: true, ...meta });
}

export const POST = PATCH;
