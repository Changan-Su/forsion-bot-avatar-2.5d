// D1-backed fixed-window rate limiting and per-user publish quotas.
// Uses a lightweight `rate_limits` table so Workers and Vitest share the exact same deterministic logic.
import type { Context } from 'hono';
import type { AppEnv } from './app';
import { positiveInt, type Env } from './env';
import { fail } from './errors';

export interface RateLimitRule {
  readonly bucket: string;
  readonly limit: number;
  readonly windowSeconds: number;
}

export const DEFAULT_RATE_LIMITS = {
  publish: { bucket: 'publish', limit: 10, windowSeconds: 600 },
  edit: { bucket: 'edit', limit: 30, windowSeconds: 600 },
  report: { bucket: 'report', limit: 10, windowSeconds: 3600 },
  like: { bucket: 'like', limit: 60, windowSeconds: 60 },
  login: { bucket: 'login', limit: 20, windowSeconds: 60 },
} as const satisfies Record<string, RateLimitRule>;

export const DEFAULT_AVATAR_DAILY_QUOTA = 10;
export const DEFAULT_AVATAR_TOTAL_QUOTA = 50;
export const DAY_MS = 24 * 60 * 60 * 1000;

export type RateLimitAction = keyof typeof DEFAULT_RATE_LIMITS;

export function resolveRateLimit(env: Env, action: RateLimitAction): RateLimitRule {
  const base = DEFAULT_RATE_LIMITS[action];
  const envLimitMap: Record<RateLimitAction, string | undefined> = {
    publish: env.RATE_LIMIT_PUBLISH,
    edit: env.RATE_LIMIT_EDIT,
    report: env.RATE_LIMIT_REPORT,
    like: env.RATE_LIMIT_LIKE,
    login: env.RATE_LIMIT_LOGIN,
  };
  const limit = positiveInt(envLimitMap[action], base.limit);
  return { bucket: base.bucket, limit, windowSeconds: base.windowSeconds };
}

export function resolveQuotas(env: Env): { daily: number; total: number } {
  return {
    daily: positiveInt(env.AVATAR_DAILY_QUOTA, DEFAULT_AVATAR_DAILY_QUOTA),
    total: positiveInt(env.AVATAR_TOTAL_QUOTA, DEFAULT_AVATAR_TOTAL_QUOTA),
  };
}

/**
 * Enforces a fixed-window counter in D1 (`rate_limits` table).
 * Throws 429 `rate_limited` with `Retry-After` when the caller exceeds the rule's limit.
 */
export async function enforceRateLimit(
  c: Context<AppEnv>,
  action: RateLimitAction,
  subject: string,
): Promise<void> {
  const rule = resolveRateLimit(c.env, action);
  const key = `${rule.bucket}:${subject}`;
  const now = Date.now();
  const nextReset = now + rule.windowSeconds * 1000;

  const row = await c.env.DB.prepare(
    `INSERT INTO rate_limits (key, count, reset_at) VALUES (?1, 1, ?2)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN rate_limits.reset_at <= ?3 THEN 1 ELSE rate_limits.count + 1 END,
       reset_at = CASE WHEN rate_limits.reset_at <= ?3 THEN ?2 ELSE rate_limits.reset_at END
     RETURNING count, reset_at`,
  )
    .bind(key, nextReset, now)
    .first<{ count: number; reset_at: number }>();

  if (row && row.count > rule.limit) {
    const retryAfter = Math.max(1, Math.ceil((row.reset_at - now) / 1000));
    fail('rate_limited', 'too many requests; try again later', {
      'retry-after': String(retryAfter),
    });
  }
}

/** Use the same expiry boundary as the counter reset in enforceRateLimit. */
export async function deleteExpiredRateLimits(db: D1Database, now = Date.now()): Promise<void> {
  await db.prepare('DELETE FROM rate_limits WHERE reset_at <= ?').bind(now).run();
}

/**
 * Enforces per-user publish quotas: 24h rolling publish count and total avatars owned by the user.
 * Throws 429 `rate_limited` when exceeded.
 */
export async function enforcePublishQuota(c: Context<AppEnv>, userId: number): Promise<void> {
  const { daily, total } = resolveQuotas(c.env);
  const now = Date.now();
  const since = now - DAY_MS;

  const row = await c.env.DB.prepare(
    `SELECT
       COUNT(*) AS total,
       COALESCE(SUM(CASE WHEN created_at >= ?1 THEN 1 ELSE 0 END), 0) AS recent,
       MIN(CASE WHEN created_at >= ?1 THEN created_at END) AS oldest_recent
     FROM avatars
     WHERE author_id = ?2`,
  )
    .bind(since, userId)
    .first<{ total: number; recent: number; oldest_recent: number | null }>();

  if (!row) return;
  if (row.total >= total) {
    fail('rate_limited', `account avatar limit reached (max ${total} avatars)`);
  }
  if (row.recent >= daily) {
    const retryAfter =
      row.oldest_recent !== null ? Math.max(1, Math.ceil((row.oldest_recent + DAY_MS - now) / 1000)) : 3600;
    fail('rate_limited', `daily publish limit reached (max ${daily} per 24 hours)`, {
      'retry-after': String(retryAfter),
    });
  }
}
