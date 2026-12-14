import { env, exports } from 'cloudflare:workers';
import nadeshiko from './fixtures/nadeshiko.json';
import type { AvatarDetail, AvatarPack } from '../src/shared/types';

export const ORIGIN = 'https://gallery.test';
export const DEV_ORIGIN = 'https://localhost';

/** A valid pack (copy of bot-avatar's avatars/nadeshiko.json), deep-cloned so tests can mutate it. */
export const pack = (): AvatarPack => structuredClone(nadeshiko) as AvatarPack;

/**
 * A tiny valid WebP data URL (the RIFF/WEBP header is all the validator sniffs). 36 bytes, so the
 * base64 has no "=" padding and tests can append more base64 to make it bigger.
 */
export const tinyWebp = (): string => {
  const bytes = new Uint8Array(36);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  bytes.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  return `data:image/webp;base64,${btoa(String.fromCharCode(...bytes))}`;
};

/** A small valid pack, for tests that create many avatars. */
export const smallPack = (name = 'small'): AvatarPack => ({
  format: 'bot-avatar-pack',
  version: 1,
  name,
  rig: { head: { x: 0.5, y: 0.5, rx: 0.3, ry: 0.3 } },
  layers: { face: tinyWebp(), flat: tinyWebp() },
});

export interface Call {
  method?: string;
  body?: unknown;
  cookie?: string;
  headers?: Record<string, string>;
  /** Override request origin/host (defaults to ORIGIN). */
  baseUrl?: string;
  /** Origin header; defaults to the request's own origin on writes. Pass null to omit it. */
  origin?: string | null;
}

export async function call(path: string, opts: Call = {}): Promise<Response> {
  const base = opts.baseUrl ?? ORIGIN;
  const method = opts.method ?? (opts.body !== undefined ? 'POST' : 'GET');
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.cookie) headers.cookie = opts.cookie;
  const write = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const defaultOrigin = new URL(base).origin;
  const origin = opts.origin === undefined ? (write ? defaultOrigin : undefined) : opts.origin;
  if (origin) headers.origin = origin;
  let body: string | undefined;
  if (opts.body !== undefined) {
    body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    headers['content-type'] ??= 'application/json';
  }
  return exports.default.fetch(new Request(`${base}${path}`, { method, headers, body, redirect: 'manual' }));
}

export async function json<T = any>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

/** Signs in through the loopback-only dev login and returns the session cookie header value. */
export async function login(name: string, githubId?: number): Promise<string> {
  const res = await call('/api/dev/login', {
    baseUrl: DEV_ORIGIN,
    body: githubId !== undefined ? { login: name, githubId } : { login: name },
  });
  if (res.status !== 200) throw new Error(`dev login failed: ${res.status} ${await res.text()}`);
  const set = res.headers.get('set-cookie') ?? '';
  const m = /gallery_session=[^;]+/.exec(set);
  if (!m) throw new Error('no session cookie');
  return m[0];
}

export async function publish(cookie: string, overrides: Record<string, unknown> = {}): Promise<AvatarDetail> {
  const res = await call('/api/avatars', {
    cookie,
    body: { name: 'Nadeshiko', description: 'test', isOriginal: true, tags: ['yuru-camp'], pack: smallPack(), agreeDisclaimer: true, ...overrides },
  });
  if (res.status !== 201) throw new Error(`publish failed: ${res.status} ${await res.text()}`);
  return json<AvatarDetail>(res);
}

/** Empties every table between tests (D1 storage is shared within a test file). */
export async function resetDb(): Promise<void> {
  await env.DB.batch(
    ['rate_limits', 'likes', 'reports', 'avatar_tags', 'avatars', 'users'].map((t) =>
      env.DB.prepare(`DELETE FROM ${t}`),
    ),
  );
}
