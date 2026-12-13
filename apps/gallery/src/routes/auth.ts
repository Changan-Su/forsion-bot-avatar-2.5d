// GitHub OAuth (web application flow) and the current-user endpoints.
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../app';
import { fail } from '../errors';
import { clientIp, currentUser } from '../http';
import { enforceRateLimit } from '../rate-limit';
import { endSession, randomToken, setOAuthState, startSession, takeOAuthState } from '../session';
import type { MeResponse } from '../shared/types';

const GITHUB_AUTHORIZE = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN = 'https://github.com/login/oauth/access_token';
const GITHUB_USER = 'https://api.github.com/user';
const USER_AGENT = 'bot-avatar-gallery';

/** Only same-site paths are allowed as a post-login destination (no open redirect). */
export function safeReturnTo(value: string | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  if (/[\u0000-\u001F]/.test(value)) return '/';
  return value.slice(0, 512);
}

interface GitHubUser {
  id: number;
  login: string;
  avatar_url?: string | null;
}

/** Creates or refreshes the user row (logins can be renamed on GitHub) and returns its id. */
export async function upsertUser(db: D1Database, gh: GitHubUser): Promise<number> {
  const row = await db
    .prepare(
      `INSERT INTO users (github_id, login, avatar_url, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (github_id) DO UPDATE SET login = excluded.login, avatar_url = excluded.avatar_url
       RETURNING id`,
    )
    .bind(gh.id, gh.login, gh.avatar_url ?? null, Date.now())
    .first<{ id: number }>();
  if (!row) fail('internal', 'could not save the user');
  return row!.id;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);
const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** Deterministic synthetic GitHub user ID for local dev login (far above real GitHub IDs). */
export function devGithubIdForLogin(login: string): number {
  let hash = 0;
  for (const ch of login.toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return 9_000_000_000 + hash;
}

/**
 * Even when DEV_LOGIN=1, only allow requests targeting localhost / 127.0.0.1 and reject any
 * request forwarded by Cloudflare from a non-loopback client IP.
 */
function isLoopbackDevRequest(c: Context<AppEnv>): boolean {
  let hostname: string;
  try {
    hostname = new URL(c.req.url).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (!LOOPBACK_HOSTS.has(hostname)) return false;
  const cfIp = c.req.header('cf-connecting-ip')?.trim().toLowerCase();
  if (cfIp && !LOOPBACK_IPS.has(cfIp)) return false;
  return true;
}

export const auth = new Hono<AppEnv>();

/** GET /api/auth/login?returnTo=/path — redirects to GitHub. */
auth.get('/auth/login', async (c) => {
  await enforceRateLimit(c, 'login', `ip:${clientIp(c)}`);
  if (!c.env.GITHUB_CLIENT_ID) fail('internal', 'GITHUB_CLIENT_ID is not configured');
  const state = randomToken();
  await setOAuthState(c, state, safeReturnTo(c.req.query('returnTo')));
  const url = new URL(GITHUB_AUTHORIZE);
  url.searchParams.set('client_id', c.env.GITHUB_CLIENT_ID);
  url.searchParams.set('redirect_uri', new URL('/api/auth/callback', c.req.url).toString());
  url.searchParams.set('state', state);
  url.searchParams.set('scope', ''); // public profile only
  url.searchParams.set('allow_signup', 'true');
  return c.redirect(url.toString(), 302);
});

/** GET /api/auth/callback?code&state — GitHub sends the user back here. */
auth.get('/auth/callback', async (c) => {
  const returnTo = await takeOAuthState(c, c.req.query('state'));
  if (returnTo === null) fail('bad_request', 'sign-in expired or was started elsewhere; try again');
  const code = c.req.query('code');
  if (!code) {
    // The user pressed "Cancel" on GitHub: go back without signing in.
    return c.redirect(returnTo!, 302);
  }

  const tokenRes = await fetch(GITHUB_TOKEN, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json', 'user-agent': USER_AGENT },
    body: JSON.stringify({
      client_id: c.env.GITHUB_CLIENT_ID,
      client_secret: c.env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: new URL('/api/auth/callback', c.req.url).toString(),
    }),
  });
  const token = (await tokenRes.json().catch(() => null)) as { access_token?: string } | null;
  if (!tokenRes.ok || !token?.access_token) fail('bad_request', 'GitHub did not accept the sign-in; try again');

  const userRes = await fetch(GITHUB_USER, {
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token!.access_token}`,
      'user-agent': USER_AGENT,
    },
  });
  const gh = (await userRes.json().catch(() => null)) as GitHubUser | null;
  if (!userRes.ok || !gh || typeof gh.id !== 'number' || typeof gh.login !== 'string')
    fail('internal', 'could not read the GitHub profile');

  // The access token is only used to read the profile once; it is not stored.
  const id = await upsertUser(c.env.DB, gh!);
  await startSession(c, id);
  return c.redirect(returnTo!, 302);
});

/** POST /api/auth/logout */
auth.post('/auth/logout', (c) => {
  endSession(c);
  return c.body(null, 204);
});

/** GET /api/me */
auth.get('/me', async (c) => {
  const user = await currentUser(c);
  const body: MeResponse = {
    user: user
      ? {
          login: user.login,
          avatarUrl: user.avatarUrl,
          isAdmin: user.isAdmin,
          banned: user.banned,
          bannedAt: user.bannedAt,
          banReason: user.banReason,
        }
      : null,
  };
  c.header('cache-control', 'no-store');
  return c.json(body);
});

/**
 * POST /api/dev/login { login, githubId? } — local development only (DEV_LOGIN=1 on loopback
 * host): signs in as a fake GitHub user without OAuth, so the front end can be tried locally.
 */
auth.post('/dev/login', async (c) => {
  if (c.env.DEV_LOGIN !== '1' || !isLoopbackDevRequest(c)) fail('not_found', 'not found');
  await enforceRateLimit(c, 'login', `ip:${clientIp(c)}`);
  const body = (await c.req.json().catch(() => ({}))) as { login?: unknown; githubId?: unknown };
  const login = typeof body.login === 'string' && /^[A-Za-z0-9-]{1,39}$/.test(body.login) ? body.login : 'dev-user';
  let githubId: number;
  if (body.githubId !== undefined) {
    if (typeof body.githubId !== 'number' || !Number.isSafeInteger(body.githubId) || body.githubId <= 0) {
      fail('bad_request', 'githubId must be a positive integer');
    }
    githubId = body.githubId as number;
  } else {
    githubId = devGithubIdForLogin(login);
  }
  const id = await upsertUser(c.env.DB, { id: githubId, login, avatar_url: null });
  await startSession(c, id);
  return c.json({ ok: true, login, githubId });
});
