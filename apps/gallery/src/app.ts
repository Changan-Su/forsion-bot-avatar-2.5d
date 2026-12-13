// The Hono app: every /api route. Everything else is served from static assets (see wrangler.jsonc).
import { Hono } from 'hono';
import type { Env } from './env';
import { ApiFailure } from './errors';
import { sameOriginWrites } from './http';
import { admin } from './routes/admin';
import { auth } from './routes/auth';
import { avatars } from './routes/avatars';
import type { ApiError } from './shared/types';

export interface CurrentUser {
  id: number;
  githubId: number;
  login: string;
  avatarUrl: string | null;
  isAdmin: boolean;
  banned: boolean;
  bannedAt: string | null;
  banReason: string | null;
}

export type AppEnv = {
  Bindings: Env;
  Variables: { user: CurrentUser | null | undefined };
};

export const app = new Hono<AppEnv>().basePath('/api');

app.use('*', async (c, next) => {
  await next();
  c.header('x-content-type-options', 'nosniff');
  if (!c.res.headers.has('cache-control')) c.header('cache-control', 'no-store');
});
app.use('*', sameOriginWrites);

app.route('/', auth);
app.route('/', avatars);
app.route('/', admin);

app.notFound((c) => c.json<ApiError>({ error: { code: 'not_found', message: 'no such API endpoint' } }, 404));

app.onError((err, c) => {
  c.header('x-content-type-options', 'nosniff');
  c.header('cache-control', 'no-store');
  if (err instanceof ApiFailure) {
    if (err.headers) {
      for (const [k, v] of Object.entries(err.headers)) c.header(k, v);
    }
    return c.json<ApiError>({ error: { code: err.code, message: err.message } }, err.status as 400);
  }
  console.error(err);
  return c.json<ApiError>({ error: { code: 'internal', message: 'internal error' } }, 500);
});
