/**
 * Best-effort, per-instance limiter. Vercel runs several function instances and
 * resets them on cold starts, so the effective limit is the Vercel Firewall rule
 * on /api/* (see docs/DEPLOY.md); this only slows bursts that hit one instance.
 */
type Bucket = { count: number; resetAt: number };

type Limit = { max: number; windowMs: number };

const buckets = new Map<string, Bucket>();

const DEFAULT_LIMIT: Limit = { max: 5, windowMs: 60_000 };

/** Auto-replies go to an address typed into the form: at most 2 per hour per address. */
export const AUTO_REPLY_LIMIT: Limit = { max: 2, windowMs: 60 * 60_000 };

const MAX_BUCKETS = 10_000;

function pruneExpired(now: number) {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

export function rateLimit(
  key: string,
  limit: Limit = DEFAULT_LIMIT,
): { ok: true } | { ok: false; retryAfterSec: number } {
  const now = Date.now();
  pruneExpired(now);
  const existing = buckets.get(key);

  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + limit.windowMs });
    return { ok: true };
  }

  if (existing.count >= limit.max) {
    return { ok: false, retryAfterSec: Math.ceil((existing.resetAt - now) / 1000) };
  }

  existing.count += 1;
  return { ok: true };
}

/**
 * Client IP. On Vercel `x-real-ip` and `x-forwarded-for` are set by the edge and
 * cannot be spoofed by the client; `x-real-ip` is preferred because it holds a single value.
 */
export function getClientIp(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return "unknown";
}
