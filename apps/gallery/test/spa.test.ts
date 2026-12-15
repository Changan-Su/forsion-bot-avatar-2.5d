import { describe, expect, it } from 'vitest';
import { call, login, publish } from './helpers';

describe('SPA static asset fallback', () => {
  it('serves the protected index.html for the root and client-side history routes', async () => {
    for (const path of ['/', '/a/demo123', '/a/demo123/edit', '/publish', '/me', '/admin', '/terms', '/privacy', '/rules']) {
      const res = await call(path);
      expect(res.status, `GET ${path}`).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/html');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
      expect(res.headers.has('cross-origin-opener-policy')).toBe(false);
      const html = await res.text();
      expect(html).toContain('<div id="app">');

      // Hash the built script, including whitespace, just as the browser does.
      const theme = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
      expect(theme).toContain('bot-avatar:theme');
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(theme));
      const hash = btoa(String.fromCharCode(...new Uint8Array(digest)));
      const directives = res.headers.get('content-security-policy')?.split(/;\s*/);
      expect(directives, path).toEqual(expect.arrayContaining([
        "default-src 'none'",
        "frame-ancestors 'none'",
        `script-src 'self' 'sha256-${hash}'`,
        "img-src 'self' data: blob: https://avatars.githubusercontent.com",
        "connect-src 'self'",
        "worker-src 'self' blob:",
      ]));
    }
  });

  it('serves robots.txt as plain text with the private routes excluded', async () => {
    const res = await call('/robots.txt');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    const rules = (await res.text()).trim().split(/\r?\n/);
    expect(rules).toEqual([
      'User-agent: *',
      'Allow: /',
      'Disallow: /api/',
      'Disallow: /admin',
      'Disallow: /me',
      'Disallow: /publish',
      'Disallow: /a/*/edit',
    ]);
  });

  it('serves the 1200 × 630 sharing image as PNG', async () => {
    const res = await call('/og.png');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('image/png');
    const bytes = await res.arrayBuffer();
    expect([...new Uint8Array(bytes, 0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const header = new DataView(bytes);
    expect(header.getUint32(16)).toBe(1200);
    expect(header.getUint32(20)).toBe(630);
  });

  it('preserves Worker JSON headers for API responses and errors', async () => {
    for (const [path, status] of [['/api/me', 200], ['/api/does-not-exist', 404]] as const) {
      const res = await call(path);
      expect(res.status).toBe(status);
      expect(res.headers.get('content-type')).toContain('application/json');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.has('content-security-policy')).toBe(false);
    }
  });

  it('keeps the thumbnail CSP and public cache policy', async () => {
    const avatar = await publish(await login('thumbnail-test'));
    const res = await call(avatar.thumbUrl);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('public, max-age=300');
  });
});
