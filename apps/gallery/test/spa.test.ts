import { describe, expect, it } from 'vitest';
import { call } from './helpers';

describe('SPA static asset fallback', () => {
  it('serves index.html for client-side history routes', async () => {
    for (const path of ['/', '/a/demo123', '/a/demo123/edit', '/publish', '/me', '/admin', '/terms', '/privacy', '/rules']) {
      const res = await call(path);
      expect(res.status, `GET ${path}`).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/html');
      const html = await res.text();
      expect(html).toContain('<div id="app">');
    }
  });

  it('keeps /api/* routed to the Worker API rather than SPA fallback', async () => {
    const res = await call('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/json');
  });
});
