// Signed cookies: the session cookie and the short-lived OAuth state cookie.
//
// Sessions are stateless HMAC-SHA256 signed cookies ({ user id, expiry }), not rows in D1: a login
// writes nothing but the user row, there is no session table to clean up, and every request
// already reads the user row (1 row) to get the current login and admin rights. The trade-off is
// that a single session can't be revoked server-side before it expires; rotating SESSION_SECRET
// signs everyone out. See README.md.
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv } from './app';
import { fail } from './errors';

export const SESSION_COOKIE = 'gallery_session';
export const STATE_COOKIE = 'gallery_oauth_state';
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const STATE_TTL_SECONDS = 10 * 60;

const enc = new TextEncoder();
const dec = new TextDecoder();

export const b64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const fromB64url = (s: string): Uint8Array => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};

const keys = new Map<string, Promise<CryptoKey>>();
const hmacKey = (secret: string): Promise<CryptoKey> => {
  let key = keys.get(secret);
  if (!key) {
    key = crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
    keys.set(secret, key);
  }
  return key;
};

const secretOf = (c: Context<AppEnv>): string => {
  const secret = c.env.SESSION_SECRET;
  if (!secret || secret.length < 16) fail('internal', 'SESSION_SECRET is not configured');
  return secret;
};

/** `<payload>.<signature>`, both base64url. `purpose` keeps a state cookie from passing as a session. */
export async function sign(secret: string, purpose: string, data: unknown): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify(data)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(`${purpose}.${payload}`));
  return `${payload}.${b64url(new Uint8Array(sig))}`;
}

export async function unsign<T>(secret: string, purpose: string, value: string | undefined): Promise<T | null> {
  if (!value) return null;
  const dot = value.indexOf('.');
  if (dot <= 0) return null;
  const payload = value.slice(0, dot);
  try {
    const sig = fromB64url(value.slice(dot + 1));
    const valid = await crypto.subtle.verify('HMAC', await hmacKey(secret), sig, enc.encode(`${purpose}.${payload}`));
    return valid ? (JSON.parse(dec.decode(fromB64url(payload))) as T) : null;
  } catch {
    return null;
  }
}

const secureFor = (c: Context<AppEnv>) => new URL(c.req.url).protocol === 'https:';

// ---- session -----------------------------------------------------------------------------------

interface SessionData {
  u: number; // users.id
  e: number; // expiry, unix ms
}

export async function startSession(c: Context<AppEnv>, userId: number): Promise<void> {
  const data: SessionData = { u: userId, e: Date.now() + SESSION_TTL_SECONDS * 1000 };
  setCookie(c, SESSION_COOKIE, await sign(secretOf(c), 'session', data), {
    path: '/',
    httpOnly: true,
    secure: secureFor(c),
    sameSite: 'Lax',
    maxAge: SESSION_TTL_SECONDS,
  });
}

/** The signed-in user's id, or null. Does not touch the database. */
export async function sessionUserId(c: Context<AppEnv>): Promise<number | null> {
  const raw = getCookie(c, SESSION_COOKIE);
  if (!raw) return null;
  const data = await unsign<SessionData>(secretOf(c), 'session', raw);
  if (!data || typeof data.u !== 'number' || typeof data.e !== 'number' || data.e < Date.now()) return null;
  return data.u;
}

export function endSession(c: Context<AppEnv>): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: secureFor(c), httpOnly: true, sameSite: 'Lax' });
}

// ---- OAuth state ------------------------------------------------------------------------------

interface StateData {
  s: string; // random state echoed by GitHub
  r: string; // where to go after signing in
  e: number;
}

export async function setOAuthState(c: Context<AppEnv>, state: string, returnTo: string): Promise<void> {
  const data: StateData = { s: state, r: returnTo, e: Date.now() + STATE_TTL_SECONDS * 1000 };
  setCookie(c, STATE_COOKIE, await sign(secretOf(c), 'oauth-state', data), {
    path: '/api/auth',
    httpOnly: true,
    secure: secureFor(c),
    sameSite: 'Lax', // GitHub sends the user back with a top-level GET, which Lax allows
    maxAge: STATE_TTL_SECONDS,
  });
}

/** Reads and clears the state cookie; returns the return path when `state` matches, else null. */
export async function takeOAuthState(c: Context<AppEnv>, state: string | undefined): Promise<string | null> {
  const data = await unsign<StateData>(secretOf(c), 'oauth-state', getCookie(c, STATE_COOKIE));
  deleteCookie(c, STATE_COOKIE, { path: '/api/auth', secure: secureFor(c), httpOnly: true, sameSite: 'Lax' });
  if (!data || !state || data.e < Date.now()) return null;
  if (!timingSafeEqual(data.s, state)) return null;
  return data.r;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Random URL-safe token with `bytes` bytes of entropy. */
export const randomToken = (bytes = 16): string => b64url(crypto.getRandomValues(new Uint8Array(bytes)));
