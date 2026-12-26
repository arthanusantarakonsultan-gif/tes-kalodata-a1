declare global {
  var __katalisRateLimits: Map<string, number[]> | undefined;
}

function getBucketStore(): Map<string, number[]> {
  if (!globalThis.__katalisRateLimits) {
    globalThis.__katalisRateLimits = new Map<string, number[]>();
  }
  return globalThis.__katalisRateLimits;
}

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export function checkSlidingWindowRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number,
  nowMs = Date.now()
): RateLimitDecision {
  const store = getBucketStore();
  const cutoff = nowMs - windowMs;
  const existing = (store.get(bucketKey) ?? []).filter((ts) => ts > cutoff);

  if (existing.length >= maxRequests) {
    const oldest = existing[0] ?? nowMs;
    const retryAfterMs = Math.max(1000, oldest + windowMs - nowMs);
    store.set(bucketKey, existing);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    };
  }

  existing.push(nowMs);
  store.set(bucketKey, existing);

  // Opportunistic pruning when map grows large
  if (store.size > 2000) {
    for (const [k, list] of store.entries()) {
      const pruned = list.filter((ts) => ts > cutoff);
      if (pruned.length === 0) store.delete(k);
      else store.set(k, pruned);
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - existing.length),
    retryAfterSeconds: 0,
  };
}

export function getRequestClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    // Entri paling kanan adalah yang ditambahkan hop terpercaya terdekat
    // (gateway Rust / platform LB). Entri paling kiri sepenuhnya dikendalikan
    // klien dan bisa dipalsukan untuk melewati rate limit.
    const parts = forwarded
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    const rightmost = parts[parts.length - 1];
    if (rightmost) return rightmost.slice(0, 64);
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);
  return 'local-client';
}

export function clearRateLimitsForTests(): void {
  globalThis.__katalisRateLimits?.clear();
}
