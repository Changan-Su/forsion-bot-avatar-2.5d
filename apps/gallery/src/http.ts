// Request helpers shared by the route modules: the current user, JSON bodies, CSRF.
import type { Context, MiddlewareHandler } from 'hono';
import type { AppEnv, CurrentUser } from './app';
import { adminGithubIds, csv } from './env';
import { fail } from './errors';
import { sessionUserId } from './session';
import { MAX_BODY_BYTES } from './shared/validate';

/** The signed-in user (one indexed row read per request, cached for the request), or null. */
export async function currentUser(c: Context<AppEnv>): Promise<CurrentUser | null> {
  const cached = c.get('user');
  if (cached !== undefined) return cached;
  let user: CurrentUser | null = null;
  const id = await sessionUserId(c);
  if (id !== null) {
    const row = await c.env.DB.prepare(
      'SELECT id, github_id, login, avatar_url, banned_at, ban_reason FROM users WHERE id = ?',
    )
      .bind(id)
      .first<{
        id: number;
        github_id: number;
        login: string;
        avatar_url: string | null;
        banned_at: number | null;
        ban_reason: string | null;
      }>();
    if (row) {
      user = {
        id: row.id,
        githubId: row.github_id,
        login: row.login,
        avatarUrl: row.avatar_url,
        isAdmin: adminGithubIds(c.env).has(row.github_id),
        banned: row.banned_at !== null,
        bannedAt: row.banned_at !== null ? new Date(row.banned_at).toISOString() : null,
        banReason: row.ban_reason,
      };
    }
  }
  c.set('user', user);
  return user;
}

export async function requireUser(c: Context<AppEnv>): Promise<CurrentUser> {
  return (await currentUser(c)) ?? fail('unauthorized', 'sign in first');
}

/** Requires a signed-in, non-banned user (used by all state-changing user endpoints). */
export async function requireActiveUser(c: Context<AppEnv>): Promise<CurrentUser> {
  const user = await requireUser(c);
  if (user.banned) {
    fail('forbidden', user.banReason ? `account is banned: ${user.banReason}` : 'account is banned');
  }
  return user;
}

export async function requireAdmin(c: Context<AppEnv>): Promise<CurrentUser> {
  const user = await requireActiveUser(c);
  if (!user.isAdmin) fail('forbidden', 'admins only');
  return user;
}

/** Best-effort client IP for unauthenticated IP-based rate limits (authoritative CF header first). */
export function clientIp(c: Context<AppEnv>): string {
  const cf = c.req.header('cf-connecting-ip')?.trim();
  if (cf) return cf;
  const xff = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
  if (xff) return xff;
  return 'unknown';
}

/** Reads a JSON body of at most `limit` bytes. */
export async function readJson(c: Context<AppEnv>, limit = MAX_BODY_BYTES): Promise<unknown> {
  const type = c.req.header('content-type') ?? '';
  if (!/^application\/json\b/i.test(type)) fail('bad_request', 'send the body as application/json');
  const declared = Number(c.req.header('content-length'));
  if (Number.isFinite(declared) && declared > limit) fail('payload_too_large', `request body is larger than ${limit} bytes`);
  const buf = await c.req.arrayBuffer();
  if (buf.byteLength > limit) fail('payload_too_large', `request body is larger than ${limit} bytes`);
  try {
    return JSON.parse(new TextDecoder().decode(buf));
  } catch {
    return fail('bad_request', 'body is not valid JSON');
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection for every state-changing /api request: the browser must say the request comes
 * from this site, either with an Origin header equal to the site's origin (or one listed in
 * APP_ORIGINS, e.g. the Vite dev server) or with `Sec-Fetch-Site: same-origin`. The session
 * cookie is also SameSite=Lax, so this is a second line of defense.
 */
export const sameOriginWrites: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!SAFE_METHODS.has(c.req.method)) {
    const self = new URL(c.req.url).origin;
    const origin = c.req.header('origin');
    const allowed = new Set([self, ...csv(c.env.APP_ORIGINS).map((s) => s.replace(/\/+$/, ''))]);
    const fetchSite = c.req.header('sec-fetch-site');
    const ok = origin ? allowed.has(origin) : fetchSite === 'same-origin';
    if (!ok) fail('forbidden', 'cross-site request refused');
  }
  await next();
};

/** Positive integer query parameter clamped to [1, max], or `fallback`. */
export function intParam(value: string | undefined, fallback: number, max: number): number {
  const n = Number.parseInt(value ?? '', 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(n, max);
}

/** Opaque pagination cursor: base64url JSON. */
export const encodeCursor = (data: unknown[]): string =>
  btoa(JSON.stringify(data)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function decodeCursor(value: string | undefined, shape: ('number' | 'string')[]): unknown[] | null {
  if (!value) return null;
  try {
    const b64 = value.replace(/-/g, '+').replace(/_/g, '/');
    const data = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)));
    if (!Array.isArray(data) || data.length !== shape.length) throw new Error();
    shape.forEach((t, i) => {
      if (typeof data[i] !== t) throw new Error();
    });
    return data;
  } catch {
    return fail('bad_request', 'invalid cursor');
  }
}
