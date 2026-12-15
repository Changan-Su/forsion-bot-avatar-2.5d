// Worker entry. /api/* goes to the Hono app (wrangler.jsonc runs the Worker first for those);
// every other path is a static asset, with index.html as the single-page-app fallback.
import { app } from './app';
import type { Env } from './env';
import { deleteExpiredRateLimits } from './rate-limit';

export default {
  fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api' || pathname.startsWith('/api/')) return app.fetch(request, env, ctx);
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Not found', { status: 404 });
  },
  scheduled(_controller, env) {
    return deleteExpiredRateLimits(env.DB);
  },
} satisfies ExportedHandler<Env>;
