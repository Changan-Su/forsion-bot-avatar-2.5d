import { createScheduledController } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/index';
import { deleteExpiredRateLimits } from '../src/rate-limit';
import type {
  AdminUserBanResponse,
  AvatarDetail,
  AvatarListResponse,
  LikeResponse,
  MeResponse,
  ReportListResponse,
  TagsResponse,
} from '../src/shared/types';
import { MAX_BODY_BYTES } from '../src/shared/validate';
import { call, DEV_ORIGIN, json, login, pack, publish, resetDb, smallPack, tinyWebp } from './helpers';

beforeEach(resetDb);

describe('session', () => {
  it('reports no user when signed out', async () => {
    const res = await call('/api/me');
    expect(await json<MeResponse>(res)).toEqual({ user: null });
  });

  it('signs in (dev login) and resolves admins strictly from immutable ADMIN_GITHUB_IDS', async () => {
    const alice = await login('alice');
    expect((await json<MeResponse>(await call('/api/me', { cookie: alice }))).user).toMatchObject({
      login: 'alice',
      isAdmin: false,
      banned: false,
      bannedAt: null,
      banReason: null,
    });
    const admin = await login('admin-user');
    expect((await json<MeResponse>(await call('/api/me', { cookie: admin }))).user).toMatchObject({
      isAdmin: true,
      banned: false,
    });

    // Explicit numeric admin ID keeps admin rights even after renaming GitHub login.
    const adminOriginal = await login('orig-admin', 10001);
    expect((await json<MeResponse>(await call('/api/me', { cookie: adminOriginal }))).user).toMatchObject({
      login: 'orig-admin',
      isAdmin: true,
    });
    const adminRenamed = await login('renamed-admin', 10001);
    expect((await json<MeResponse>(await call('/api/me', { cookie: adminRenamed }))).user).toMatchObject({
      login: 'renamed-admin',
      isAdmin: true,
    });

    // Another user claiming the old admin login (or "Admin-User") with a non-admin github_id is NOT admin.
    const imposter = await login('orig-admin', 20002);
    expect((await json<MeResponse>(await call('/api/me', { cookie: imposter }))).user).toMatchObject({
      login: 'orig-admin',
      isAdmin: false,
    });
    const imposter2 = await login('Admin-User', 20003);
    expect((await json<MeResponse>(await call('/api/me', { cookie: imposter2 }))).user).toMatchObject({
      login: 'Admin-User',
      isAdmin: false,
    });
    expect((await call('/api/admin/reports', { cookie: imposter2 })).status).toBe(403);
  });

  it('sets the session cookie HttpOnly, SameSite=Lax and Secure on https', async () => {
    const res = await call('/api/dev/login', { baseUrl: DEV_ORIGIN, body: { login: 'alice' } });
    expect(res.status).toBe(200);
    const set = res.headers.get('set-cookie') ?? '';
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=Lax/i);
    expect(set).toMatch(/Secure/i);
  });

  it('ignores a tampered session cookie', async () => {
    const alice = await login('alice');
    const [name, value] = alice.split('=');
    const [payload, sig] = value.split('.');
    const forged = `${name}=${payload}.${sig.slice(0, -2)}AA`;
    expect(await json<MeResponse>(await call('/api/me', { cookie: forged }))).toEqual({ user: null });
  });

  it('logs out by clearing the cookie', async () => {
    const res = await call('/api/auth/logout', { method: 'POST', cookie: await login('alice') });
    expect(res.status).toBe(204);
    expect(res.headers.get('set-cookie')).toMatch(/gallery_session=;/);
  });
});

describe('OAuth', () => {
  it('redirects to GitHub with a state that the callback checks', async () => {
    const res = await call('/api/auth/login?returnTo=/publish');
    expect(res.status).toBe(302);
    const url = new URL(res.headers.get('location')!);
    expect(url.origin + url.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(url.searchParams.get('client_id')).toBe('test-client-id');
    expect(url.searchParams.get('redirect_uri')).toBe('https://gallery.test/api/auth/callback');
    const state = url.searchParams.get('state')!;
    expect(state).toBeTruthy();
    const stateCookie = /gallery_oauth_state=[^;]+/.exec(res.headers.get('set-cookie') ?? '')![0];

    // Wrong state → refused before GitHub is ever called.
    const bad = await call(`/api/auth/callback?code=x&state=wrong`, { cookie: stateCookie });
    expect(bad.status).toBe(400);
    // No state cookie at all → refused.
    const none = await call(`/api/auth/callback?code=x&state=${state}`);
    expect(none.status).toBe(400);
    // Matching state, user cancelled on GitHub (no code) → back to returnTo without a session.
    const cancel = await call(`/api/auth/callback?state=${state}&error=access_denied`, { cookie: stateCookie });
    expect(cancel.status).toBe(302);
    expect(cancel.headers.get('location')).toBe('/publish');
    expect(cancel.headers.get('set-cookie') ?? '').not.toMatch(/gallery_session=[^;]/);
  });

  it('never redirects off-site after login', async () => {
    const res = await call('/api/auth/login?returnTo=//evil.example/x');
    const stateCookie = /gallery_oauth_state=[^;]+/.exec(res.headers.get('set-cookie') ?? '')![0];
    const state = new URL(res.headers.get('location')!).searchParams.get('state');
    const back = await call(`/api/auth/callback?state=${state}`, { cookie: stateCookie });
    expect(back.headers.get('location')).toBe('/');
  });
});

describe('publishing', () => {
  it('publishes the Nadeshiko sample pack', async () => {
    const alice = await login('alice');
    const res = await call('/api/avatars', {
      cookie: alice,
      body: {
        name: ' 抚子 ', description: 'Yuru Camp',
        isOriginal: false, sourceTag: '#Yuru-Camp', characterTag: 'Nadeshiko',
        tags: ['Yuru Camp', 'yuru-camp'], pack: pack(), agreeDisclaimer: true,
      },
    });
    expect(res.status).toBe(201);
    const a = await json<AvatarDetail>(res);
    expect(a).toMatchObject({ name: '抚子', tags: ['yuru-camp', 'nadeshiko'], author: { login: 'alice' }, isMine: true, likeCount: 0, status: 'published' });
    expect(a.packSize).toBeGreaterThan(150_000);

    const stored = await call(a.packUrl);
    expect(stored.status).toBe(200);
    expect((await json(stored)).layers.face).toBe(pack().layers.face);
  });

  it('requires sign-in for every write (401)', async () => {
    const alice = await login('alice');
    const a = await publish(alice);
    const writes: [string, string, unknown?][] = [
      ['POST', '/api/avatars', { name: 'x', isOriginal: true, pack: smallPack(), agreeDisclaimer: true }],
      ['PATCH', `/api/avatars/${a.id}`, { name: 'y' }],
      ['DELETE', `/api/avatars/${a.id}`],
      ['POST', `/api/avatars/${a.id}/like`],
      ['DELETE', `/api/avatars/${a.id}/like`],
      ['POST', `/api/avatars/${a.id}/report`, { reason: 'other' }],
    ];
    for (const [method, path, body] of writes) {
      const res = await call(path, { method, body });
      expect(res.status, `${method} ${path}`).toBe(401);
      expect((await json(res)).error.code).toBe('unauthorized');
    }
  });

  it('refuses to publish without agreeing to the disclaimer', async () => {
    const res = await call('/api/avatars', { cookie: await login('alice'), body: { name: 'x', isOriginal: true, pack: smallPack() } });
    expect(res.status).toBe(400);
  });

  it('refuses invalid packs with invalid_pack', async () => {
    const alice = await login('alice');
    const p = smallPack();
    (p.layers as Record<string, unknown>).hair = 'https://evil.example/a.webp';
    const res = await call('/api/avatars', { cookie: alice, body: { name: 'x', isOriginal: true, pack: p, agreeDisclaimer: true } });
    expect(res.status).toBe(400);
    expect((await json(res)).error.code).toBe('invalid_pack');
  });

  it('refuses a body over the size limit with 413', async () => {
    const alice = await login('alice');
    const p = smallPack();
    p.layers.back = tinyWebp() + 'AAAA'.repeat(Math.ceil(MAX_BODY_BYTES / 4));
    const res = await call('/api/avatars', { cookie: alice, body: { name: 'x', isOriginal: true, pack: p, agreeDisclaimer: true } });
    expect(res.status).toBe(413);
    expect((await json(res)).error.code).toBe('payload_too_large');
  });

  it('refuses cross-site writes (CSRF)', async () => {
    const alice = await login('alice');
    const evil = await call('/api/avatars', {
      cookie: alice,
      origin: 'https://evil.example',
      body: { name: 'x', isOriginal: true, pack: smallPack(), agreeDisclaimer: true },
    });
    expect(evil.status).toBe(403);
    const noOrigin = await call('/api/avatars', {
      cookie: alice,
      origin: null,
      body: { name: 'x', isOriginal: true, pack: smallPack(), agreeDisclaimer: true },
    });
    expect(noOrigin.status).toBe(403);
    const sameSite = await call('/api/avatars', {
      cookie: alice,
      origin: null,
      headers: { 'sec-fetch-site': 'same-origin' },
      body: { name: 'x', isOriginal: true, pack: smallPack(), agreeDisclaimer: true },
    });
    expect(sameSite.status).toBe(201);
  });
});

describe('editing and deleting', () => {
  it('lets only the author edit (403 for others)', async () => {
    const alice = await login('alice');
    const bob = await login('bob');
    const a = await publish(alice);

    const byBob = await call(`/api/avatars/${a.id}`, { method: 'PATCH', cookie: bob, body: { name: 'mine now' } });
    expect(byBob.status).toBe(403);

    const res = await call(`/api/avatars/${a.id}`, {
      method: 'PATCH',
      cookie: alice,
      body: { name: 'Renamed', tags: ['oc'], pack: smallPack('v2') },
    });
    expect(res.status).toBe(200);
    const updated = await json<AvatarDetail>(res);
    expect(updated).toMatchObject({ name: 'Renamed', tags: ['original', 'oc'] });
    expect(updated.thumbUrl).not.toBe(a.thumbUrl); // new pack → new thumbnail version
    expect((await json(await call(a.packUrl))).name).toBe('v2');
  });

  it('lets only the author or an admin delete (403 for others)', async () => {
    const alice = await login('alice');
    const bob = await login('bob');
    const admin = await login('admin-user');
    const a = await publish(alice);
    const b = await publish(alice);

    expect((await call(`/api/avatars/${a.id}`, { method: 'DELETE', cookie: bob })).status).toBe(403);
    expect((await call(`/api/avatars/${a.id}`, { method: 'DELETE', cookie: alice })).status).toBe(204);
    expect((await call(`/api/avatars/${a.id}`)).status).toBe(404);
    expect((await call(`/api/avatars/${b.id}`, { method: 'DELETE', cookie: admin })).status).toBe(204);
  });

  it('deletes likes and tags on clean author delete, and preserves reports when admin deletes', async () => {
    const alice = await login('alice');
    const bob = await login('bob');
    const admin = await login('admin-user');

    // Clean published avatar (no reports): author can delete it; likes & tags are cleaned up.
    const clean = await publish(alice);
    await call(`/api/avatars/${clean.id}/like`, { method: 'POST', cookie: bob });
    expect((await call(`/api/avatars/${clean.id}`, { method: 'DELETE', cookie: alice })).status).toBe(204);
    for (const t of ['likes', 'avatar_tags']) {
      const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first<{ n: number }>();
      expect(n?.n, t).toBe(0);
    }

    // Reported avatar: author is forbidden from deleting it to prevent evidence destruction.
    const reported = await publish(alice, { name: 'ReportedBot' });
    await call(`/api/avatars/${reported.id}/like`, { method: 'POST', cookie: bob });
    const rep = await call(`/api/avatars/${reported.id}/report`, { cookie: bob, body: { reason: 'copyright' } });
    expect(rep.status).toBe(201);
    expect((await call(`/api/avatars/${reported.id}`, { method: 'DELETE', cookie: alice })).status).toBe(403);

    // Even if an admin deletes the avatar, the report audit record is preserved (never cascade-wiped).
    expect((await call(`/api/avatars/${reported.id}`, { method: 'DELETE', cookie: admin })).status).toBe(204);
    expect((await call(`/api/avatars/${reported.id}`)).status).toBe(404);
    const reportsCount = await env.DB.prepare('SELECT COUNT(*) AS n FROM reports WHERE avatar_id = ?')
      .bind(reported.id)
      .first<{ n: number }>();
    expect(reportsCount?.n).toBe(1);

    const queue = await json<ReportListResponse>(await call('/api/admin/reports?status=all', { cookie: admin }));
    expect(queue.items).toHaveLength(1);
    expect(queue.items[0].avatar).toMatchObject({
      id: reported.id,
      name: 'ReportedBot',
      status: 'removed',
      deleted: true,
      author: { login: 'alice' },
    });
  });
});

describe('listing', () => {
  it('never returns pack or thumbnail data in lists', async () => {
    const alice = await login('alice');
    await publish(alice, { pack: pack() });
    const res = await call('/api/avatars');
    const text = await res.text();
    expect(text.length).toBeLessThan(5_000);
    const list = JSON.parse(text) as AvatarListResponse;
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).not.toHaveProperty('pack');
    expect(list.items[0]).not.toHaveProperty('thumb');
    expect(list.items[0].thumbUrl).toMatch(/^\/api\/avatars\/[\w-]+\/thumb\?v=\d+$/);
    expect(text).not.toContain('data:image');
  });

  it('searches by name, filters by tag and author, and sorts by newest or likes', async () => {
    const alice = await login('alice');
    const bob = await login('bob');
    const a = await publish(alice, { name: 'Nadeshiko', tags: ['yuru-camp'] });
    const b = await publish(alice, { name: 'Rin 100%', tags: ['yuru-camp', 'oc'] });
    const c = await publish(bob, { name: 'Bocchi', tags: ['bocchi'] });
    await call(`/api/avatars/${a.id}/like`, { method: 'POST', cookie: alice });
    await call(`/api/avatars/${a.id}/like`, { method: 'POST', cookie: bob });
    await call(`/api/avatars/${c.id}/like`, { method: 'POST', cookie: bob });

    const ids = async (q: string) => (await json<AvatarListResponse>(await call(`/api/avatars${q}`))).items.map((i) => i.id);
    expect(await ids('')).toEqual([c.id, b.id, a.id]);
    expect(await ids('?sort=popular')).toEqual([a.id, c.id, b.id]);
    expect(await ids('?q=nade')).toEqual([a.id]);
    expect(await ids('?q=100%25')).toEqual([b.id]); // "%" is matched literally
    expect(await ids('?q=%25')).toEqual([b.id]);
    expect(await ids('?tag=Yuru-Camp')).toEqual([b.id, a.id]);
    expect(await ids('?author=BOB')).toEqual([c.id]);
    expect(await ids('?author=nobody')).toEqual([]);
  });

  it('pages with a cursor', async () => {
    const alice = await login('alice');
    for (let i = 0; i < 5; i++) await publish(alice, { name: `a${i}` });
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res = await call(`/api/avatars?sort=popular&limit=2${cursor ? `&cursor=${cursor}` : ''}`);
      const page = await json<AvatarListResponse>(res);
      seen.push(...page.items.map((i) => i.name));
      cursor = page.nextCursor;
      pages++;
    } while (cursor);
    expect(pages).toBe(3);
    expect(new Set(seen).size).toBe(5);
    expect((await call('/api/avatars?cursor=garbage')).status).toBe(400);
  });

  it('counts popular tags among published avatars', async () => {
    const alice = await login('alice');
    await publish(alice, { tags: ['yuru-camp', 'oc'] });
    await publish(alice, { tags: ['yuru-camp'] });
    const body = await json<TagsResponse>(await call('/api/tags'));
    expect(body.tags).toEqual([
      { tag: 'original', count: 2 },
      { tag: 'yuru-camp', count: 2 },
      { tag: 'oc', count: 1 },
    ]);
  });

  it('shows a signed-in user all of their own avatars, whatever the status', async () => {
    const alice = await login('alice');
    const admin = await login('admin-user');
    const a = await publish(alice);
    await call(`/api/admin/avatars/${a.id}/status`, { cookie: admin, body: { action: 'remove' } });
    const mine = await json<AvatarListResponse>(await call('/api/me/avatars', { cookie: alice }));
    expect(mine.items.map((i) => [i.id, i.status])).toEqual([[a.id, 'removed']]);
    expect((await call('/api/me/avatars')).status).toBe(401);
  });
});

describe('thumbnail', () => {
  it('serves published thumbnails with short max-age + ETag (no immutable) and no-store when moderated', async () => {
    const alice = await login('alice');
    const admin = await login('admin-user');
    const a = await publish(alice, { pack: pack() });
    const res = await call(a.thumbUrl);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/webp');
    const cc = res.headers.get('cache-control') ?? '';
    expect(cc).toBe('public, max-age=300');
    expect(cc).not.toContain('immutable');
    expect(cc).not.toContain('31536000');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(String.fromCharCode(...bytes.subarray(8, 12))).toBe('WEBP');
    const etag = res.headers.get('etag')!;
    expect(etag).toBe(`"${a.id}-${Date.parse(a.updatedAt)}"`);
    const cached = await call(a.thumbUrl, { headers: { 'if-none-match': etag } });
    expect(cached.status).toBe(304);
    expect(await cached.text()).toBe('');
    expect(cached.headers.get('etag')).toBe(etag);
    expect(cached.headers.get('cache-control')).toBe(cc);

    // Admin hide rotates updated_at and makes public thumb return 404 + Cache-Control: no-store even with old ETag.
    const hideRes = await call(`/api/admin/avatars/${a.id}/status`, { cookie: admin, body: { action: 'hide' } });
    expect(hideRes.status).toBe(200);
    const hiddenThumb = await call(a.thumbUrl, { headers: { 'if-none-match': etag } });
    expect(hiddenThumb.status).toBe(404);
    expect(hiddenThumb.headers.get('cache-control')).toContain('no-store');

    const hiddenPack = await call(a.packUrl);
    expect(hiddenPack.status).toBe(410);
    expect(hiddenPack.headers.get('cache-control')).toContain('no-store');

    // Admin restore advances updated_at again so the ETag changes.
    await call(`/api/admin/avatars/${a.id}/status`, { cookie: admin, body: { action: 'restore' } });
    const restoredDetail = await json<AvatarDetail>(await call(`/api/avatars/${a.id}`));
    expect(restoredDetail.thumbUrl).not.toBe(a.thumbUrl);
    const restoredThumb = await call(restoredDetail.thumbUrl, { headers: { 'if-none-match': etag } });
    expect(restoredThumb.status).toBe(200);
    expect(restoredThumb.headers.get('etag')).not.toBe(etag);
  });

  it('short-circuits a cache hit before parsing or decoding the stored data URL', async () => {
    const a = await publish(await login('alice'));
    const etag = (await call(a.thumbUrl)).headers.get('etag')!;
    // Make parsing fail if the handler touches the payload on revalidation.
    await env.DB.prepare("UPDATE avatars SET thumb = 'invalid' WHERE id = ?").bind(a.id).run();
    const cached = await call(a.thumbUrl, { headers: { 'if-none-match': etag } });
    expect(cached.status).toBe(304);
    expect(await cached.text()).toBe('');
  });

  it.each(['hide', 'remove'])('checks access before conditional requests after %s', async (action) => {
    const alice = await login('alice');
    const bob = await login('bob');
    const admin = await login('admin-user');
    const a = await publish(alice);
    const old = (await call(a.thumbUrl)).headers.get('etag')!;
    const moderation = await call(`/api/admin/avatars/${a.id}/status`, { cookie: admin, body: { action } });
    expect(moderation.status).toBe(200);
    const current = (await call(a.thumbUrl, { cookie: alice })).headers.get('etag')!;
    expect(current).not.toBe(old);
    for (const etag of [old, current]) {
      for (const cookie of [undefined, bob]) {
        const denied = await call(a.thumbUrl, { cookie, headers: { 'if-none-match': etag } });
        expect(denied.status).toBe(404);
        expect(denied.headers.get('cache-control')).toBe('no-store');
      }
    }
    for (const cookie of [alice, admin]) {
      const allowed = await call(a.thumbUrl, { cookie, headers: { 'if-none-match': current } });
      expect(allowed.status).toBe(200);
      expect(allowed.headers.get('cache-control')).toBe('private, no-store');
      expect(allowed.headers.get('vary')).toContain('Cookie');
      expect(allowed.headers.get('etag')).toBe(current);
    }
  });
});

describe('likes', () => {
  it('is idempotent and keeps the count right', async () => {
    const alice = await login('alice');
    const bob = await login('bob');
    const a = await publish(alice);
    const like = async (cookie: string, method: string) =>
      json<LikeResponse>(await call(`/api/avatars/${a.id}/like`, { method, cookie }));

    expect(await like(bob, 'POST')).toEqual({ liked: true, likeCount: 1 });
    expect(await like(bob, 'POST')).toEqual({ liked: true, likeCount: 1 });
    expect(await like(alice, 'POST')).toEqual({ liked: true, likeCount: 2 });
    expect(await like(bob, 'DELETE')).toEqual({ liked: false, likeCount: 1 });
    expect(await like(bob, 'DELETE')).toEqual({ liked: false, likeCount: 1 });

    const detail = await json<AvatarDetail>(await call(`/api/avatars/${a.id}`, { cookie: alice }));
    expect(detail).toMatchObject({ likeCount: 1, likedByMe: true, isMine: true });
    const asBob = await json<AvatarDetail>(await call(`/api/avatars/${a.id}`, { cookie: bob }));
    expect(asBob).toMatchObject({ likedByMe: false, isMine: false });
  });
});

describe('reports and moderation', () => {
  it('accepts one report per user per avatar', async () => {
    const alice = await login('alice');
    const bob = await login('bob');
    const a = await publish(alice);
    const first = await call(`/api/avatars/${a.id}/report`, { cookie: bob, body: { reason: 'copyright', detail: 'not theirs' } });
    expect(first.status).toBe(201);
    const again = await call(`/api/avatars/${a.id}/report`, { cookie: bob, body: { reason: 'other' } });
    expect(again.status).toBe(409);
    expect((await json(again)).error.code).toBe('conflict');
    const badReason = await call(`/api/avatars/${a.id}/report`, { cookie: alice, body: { reason: 'spam' } });
    expect(badReason.status).toBe(400);
  });

  it('keeps the admin endpoints to admins', async () => {
    const alice = await login('alice');
    const a = await publish(alice);
    expect((await call('/api/admin/reports', { cookie: alice })).status).toBe(403);
    expect((await call('/api/admin/reports')).status).toBe(401);
    expect((await call(`/api/admin/avatars/${a.id}/status`, { cookie: alice, body: { action: 'hide' } })).status).toBe(403);
  });

  it('takes an avatar down and restores it', async () => {
    const alice = await login('alice');
    const bob = await login('bob');
    const admin = await login('admin-user');
    const a = await publish(alice);
    await call(`/api/avatars/${a.id}/report`, { cookie: bob, body: { reason: 'inappropriate' } });

    const reports = await json<ReportListResponse>(await call('/api/admin/reports', { cookie: admin }));
    expect(reports.items).toHaveLength(1);
    expect(reports.items[0]).toMatchObject({ reason: 'inappropriate', reporter: { login: 'bob' }, avatar: { id: a.id, author: { login: 'alice' } } });

    for (const action of ['hide', 'remove'] as const) {
      const res = await call(`/api/admin/avatars/${a.id}/status`, { cookie: admin, body: { action } });
      expect(res.status).toBe(200);
      const listIds = (await json<AvatarListResponse>(await call('/api/avatars'))).items.map((i) => i.id);
      expect(listIds).not.toContain(a.id);
      expect([404, 410]).toContain((await call(a.packUrl)).status);
      expect([404, 410]).toContain((await call(a.packUrl, { origin: 'https://bot-avatar.com' })).status);
      expect((await call(`/api/avatars/${a.id}`)).status).toBe(404);
      expect((await call(a.thumbUrl)).status).toBe(404);
      // The author still sees it (and its thumbnail) on their own page.
      expect((await call(`/api/avatars/${a.id}`, { cookie: alice })).status).toBe(200);
      expect((await call(a.thumbUrl, { cookie: alice })).status).toBe(200);
      // Hidden and removed avatars cannot be edited or deleted by the author (evidence protection).
      expect(
        (await call(`/api/avatars/${a.id}`, { method: 'PATCH', cookie: alice, body: { name: 'tampered', status: 'published', pack: smallPack('clean') } })).status,
      ).toBe(403);
      expect((await call(`/api/avatars/${a.id}`, { method: 'DELETE', cookie: alice })).status).toBe(403);
    }

    const resolved = await call(`/api/admin/reports/${reports.items[0].id}`, { cookie: admin, body: { action: 'resolve' } });
    expect(await json(resolved)).toMatchObject({ status: 'resolved' });
    expect((await json<ReportListResponse>(await call('/api/admin/reports', { cookie: admin }))).items).toHaveLength(0);
    expect((await json<ReportListResponse>(await call('/api/admin/reports?status=all', { cookie: admin }))).items).toHaveLength(1);

    await call(`/api/admin/avatars/${a.id}/status`, { cookie: admin, body: { action: 'restore' } });
    expect((await json<AvatarListResponse>(await call('/api/avatars'))).items.map((i) => i.id)).toEqual([a.id]);
    expect((await call(a.packUrl)).status).toBe(200);
  });

  it('rejects unknown moderation actions', async () => {
    const admin = await login('admin-user');
    const a = await publish(await login('alice'));
    expect((await call(`/api/admin/avatars/${a.id}/status`, { cookie: admin, body: { action: 'nuke' } })).status).toBe(400);
    expect((await call(`/api/admin/avatars/nope/status`, { cookie: admin, body: { action: 'hide' } })).status).toBe(404);
  });

  it('allows re-reporting after a dismissed report once the author modifies the avatar, while blocking duplicate open reports', async () => {
    const alice = await login('alice');
    const bob = await login('bob');
    const admin = await login('admin-user');
    const a = await publish(alice, { name: 'Original', pack: smallPack('v1') });

    // Initial report on revision 1.
    const r1 = await call(`/api/avatars/${a.id}/report`, { cookie: bob, body: { reason: 'inappropriate', detail: 'v1' } });
    expect(r1.status).toBe(201);
    const { id: r1Id } = await json<{ id: number }>(r1);

    // Duplicate open report on revision 1 -> 409.
    expect((await call(`/api/avatars/${a.id}/report`, { cookie: bob, body: { reason: 'other' } })).status).toBe(409);

    // Even if author edits while Bob's report is still open, Bob cannot stack another open report -> 409.
    expect((await call(`/api/avatars/${a.id}`, { method: 'PATCH', cookie: alice, body: { name: 'Rev2' } })).status).toBe(200);
    expect((await call(`/api/avatars/${a.id}/report`, { cookie: bob, body: { reason: 'other' } })).status).toBe(409);

    // Admin dismisses r1 (which was filed on revision 1).
    expect((await call(`/api/admin/reports/${r1Id}`, { cookie: admin, body: { action: 'dismiss' } })).status).toBe(200);

    // Now Bob can report revision 2 (since r1 is dismissed and content changed)!
    const r2 = await call(`/api/avatars/${a.id}/report`, { cookie: bob, body: { reason: 'copyright', detail: 'v2' } });
    expect(r2.status).toBe(201);
    const { id: r2Id } = await json<{ id: number }>(r2);

    // Dismiss r2 without author editing again -> Bob still cannot spam reports on the same revision 2.
    expect((await call(`/api/admin/reports/${r2Id}`, { cookie: admin, body: { action: 'dismiss' } })).status).toBe(200);
    expect((await call(`/api/avatars/${a.id}/report`, { cookie: bob, body: { reason: 'copyright' } })).status).toBe(409);

    // Author replaces the pack (revision 3) -> Bob can report again!
    expect((await call(`/api/avatars/${a.id}`, { method: 'PATCH', cookie: alice, body: { pack: smallPack('v3') } })).status).toBe(200);
    const r3 = await call(`/api/avatars/${a.id}/report`, { cookie: bob, body: { reason: 'inappropriate', detail: 'replaced pack' } });
    expect(r3.status).toBe(201);

    const openReports = await json<ReportListResponse>(await call('/api/admin/reports?status=open', { cookie: admin }));
    expect(openReports.items).toHaveLength(1);
    expect(openReports.items[0]).toMatchObject({ avatarRevision: 3, detail: 'replaced pack' });
  });

  it('bans and unbans users, hides their published avatars on ban, and blocks all write endpoints for banned users', async () => {
    const alice = await login('alice');
    const bob = await login('bob');
    const admin = await login('admin-user');
    const aliceAvatar = await publish(alice, { name: 'AliceBot' });
    const bobAvatar = await publish(bob, { name: 'BobBot' });

    await call(`/api/avatars/${aliceAvatar.id}/report`, { cookie: bob, body: { reason: 'inappropriate' } });
    const reports = await json<ReportListResponse>(await call('/api/admin/reports', { cookie: admin }));
    const aliceId = reports.items[0].avatar.author.id;
    expect(aliceId).toBeGreaterThan(0);
    expect(reports.items[0].avatar.author.banned).toBe(false);

    // Non-admin cannot ban.
    expect((await call(`/api/admin/users/${aliceId}/ban`, { cookie: bob, body: { action: 'ban' } })).status).toBe(403);

    // Admin cannot ban themselves.
    const adminRow = await env.DB.prepare("SELECT id FROM users WHERE login = 'admin-user'").first<{ id: number }>();
    expect((await call(`/api/admin/users/${adminRow!.id}/ban`, { cookie: admin, body: { action: 'ban' } })).status).toBe(400);

    // Admin bans Alice; her published avatars are automatically hidden.
    const banRes = await call(`/api/admin/users/${aliceId}/ban`, {
      cookie: admin,
      body: { action: 'ban', reason: 'repeated abuse' },
    });
    expect(banRes.status).toBe(200);
    expect(await json<AdminUserBanResponse>(banRes)).toMatchObject({
      id: aliceId,
      login: 'alice',
      banned: true,
      banReason: 'repeated abuse',
      hiddenAvatarsCount: 1,
    });

    // Public list no longer shows Alice's avatar; /api/me and /api/admin/reports expose ban status.
    expect((await json<AvatarListResponse>(await call('/api/avatars'))).items.map((i) => i.id)).toEqual([bobAvatar.id]);
    expect((await json<MeResponse>(await call('/api/me', { cookie: alice }))).user).toMatchObject({
      login: 'alice',
      banned: true,
      banReason: 'repeated abuse',
    });
    const afterBanReports = await json<ReportListResponse>(await call('/api/admin/reports', { cookie: admin }));
    expect(afterBanReports.items[0].avatar).toMatchObject({
      status: 'hidden',
      author: { id: aliceId, banned: true, banReason: 'repeated abuse' },
    });

    // All write endpoints return 403 for banned Alice.
    const bannedWrites: [string, string, unknown?][] = [
      ['POST', '/api/avatars', { name: 'new', pack: smallPack(), agreeDisclaimer: true }],
      ['PATCH', `/api/avatars/${aliceAvatar.id}`, { name: 'edit' }],
      ['DELETE', `/api/avatars/${aliceAvatar.id}`],
      ['POST', `/api/avatars/${bobAvatar.id}/like`],
      ['DELETE', `/api/avatars/${bobAvatar.id}/like`],
      ['POST', `/api/avatars/${bobAvatar.id}/report`, { reason: 'other' }],
    ];
    for (const [method, path, body] of bannedWrites) {
      const res = await call(path, { method, cookie: alice, body });
      expect(res.status, `${method} ${path}`).toBe(403);
      expect((await json(res)).error.code).toBe('forbidden');
    }

    // Banned user can still read /api/me/avatars and log out.
    expect((await call('/api/me/avatars', { cookie: alice })).status).toBe(200);

    // Admin unbans Alice -> she can write again.
    const unbanRes = await call(`/api/admin/users/${aliceId}/ban`, {
      cookie: admin,
      body: { action: 'unban' },
    });
    expect(unbanRes.status).toBe(200);
    expect(await json<AdminUserBanResponse>(unbanRes)).toMatchObject({ banned: false, banReason: null });
    expect((await json<MeResponse>(await call('/api/me', { cookie: alice }))).user).toMatchObject({
      banned: false,
      bannedAt: null,
      banReason: null,
    });
    expect((await call(`/api/avatars/${bobAvatar.id}/like`, { method: 'POST', cookie: alice })).status).toBe(200);
  });
});

describe('rate limiting and publish quotas', () => {
  async function withEnv(patch: Record<string, string | undefined>, fn: () => Promise<void>) {
    const prev: Record<string, string | undefined> = {};
    const target = env as unknown as Record<string, string | undefined>;
    for (const [k, v] of Object.entries(patch)) {
      prev[k] = target[k];
      target[k] = v;
    }
    try {
      await fn();
    } finally {
      for (const [k, v] of Object.entries(prev)) target[k] = v;
    }
  }

  it('rate-limits publish, edit, like, and report per user with 429 + Retry-After', async () => {
    await withEnv(
      { RATE_LIMIT_PUBLISH: '2', RATE_LIMIT_EDIT: '2', RATE_LIMIT_LIKE: '2', RATE_LIMIT_REPORT: '1' },
      async () => {
        const alice = await login('alice');
        const bob = await login('bob');

        // Publish rate limit (2 allowed, 3rd -> 429)
        const a1 = await publish(alice, { name: 'a1' });
        const a2 = await publish(alice, { name: 'a2' });
        const pubOver = await call('/api/avatars', {
          cookie: alice,
          body: { name: 'a3', pack: smallPack(), agreeDisclaimer: true },
        });
        expect(pubOver.status).toBe(429);
        expect(Number(pubOver.headers.get('retry-after'))).toBeGreaterThan(0);
        expect((await json(pubOver)).error.code).toBe('rate_limited');
        // Another user has an independent bucket.
        expect((await publish(bob, { name: 'b1' })).id).toBeTruthy();

        // Edit rate limit (2 allowed, 3rd -> 429)
        expect((await call(`/api/avatars/${a1.id}`, { method: 'PATCH', cookie: alice, body: { name: 'e1' } })).status).toBe(200);
        expect((await call(`/api/avatars/${a1.id}`, { method: 'PATCH', cookie: alice, body: { name: 'e2' } })).status).toBe(200);
        const editOver = await call(`/api/avatars/${a1.id}`, { method: 'PATCH', cookie: alice, body: { name: 'e3' } });
        expect(editOver.status).toBe(429);
        expect(Number(editOver.headers.get('retry-after'))).toBeGreaterThan(0);

        // Like rate limit (2 allowed, 3rd -> 429)
        expect((await call(`/api/avatars/${a1.id}/like`, { method: 'POST', cookie: bob })).status).toBe(200);
        expect((await call(`/api/avatars/${a1.id}/like`, { method: 'DELETE', cookie: bob })).status).toBe(200);
        const likeOver = await call(`/api/avatars/${a1.id}/like`, { method: 'POST', cookie: bob });
        expect(likeOver.status).toBe(429);
        expect(Number(likeOver.headers.get('retry-after'))).toBeGreaterThan(0);

        // Report rate limit (1 allowed, 2nd on another avatar -> 429)
        expect((await call(`/api/avatars/${a1.id}/report`, { cookie: bob, body: { reason: 'other' } })).status).toBe(201);
        const repOver = await call(`/api/avatars/${a2.id}/report`, { cookie: bob, body: { reason: 'other' } });
        expect(repOver.status).toBe(429);
        expect(Number(repOver.headers.get('retry-after'))).toBeGreaterThan(0);

        // Window expiration resets the bucket deterministically.
        await env.DB.prepare('UPDATE rate_limits SET reset_at = ?').bind(Date.now() - 1000).run();
        expect((await call(`/api/avatars/${a1.id}`, { method: 'PATCH', cookie: alice, body: { name: 'e4' } })).status).toBe(200);
      },
    );
  });

  it('rate-limits login initiation per client IP', async () => {
    await withEnv({ RATE_LIMIT_LOGIN: '2' }, async () => {
      const ip1 = { 'cf-connecting-ip': '203.0.113.1' };
      const ip2 = { 'cf-connecting-ip': '203.0.113.2' };
      expect((await call('/api/auth/login', { headers: ip1 })).status).toBe(302);
      expect((await call('/api/auth/login', { headers: ip1 })).status).toBe(302);
      const over = await call('/api/auth/login', { headers: ip1 });
      expect(over.status).toBe(429);
      expect(Number(over.headers.get('retry-after'))).toBeGreaterThan(0);
      expect((await json(over)).error.code).toBe('rate_limited');
      // Different IP is unaffected.
      expect((await call('/api/auth/login', { headers: ip2 })).status).toBe(302);
    });
  });

  it('deletes expired IP and user counters through the reset boundary only', async () => {
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO rate_limits (key, count, reset_at) VALUES
       ('login:ip:203.0.113.1', 3, ?), ('publish:u:1', 2, ?), ('edit:u:2', 4, ?)`,
    ).bind(now - 1, now, now + 1).run();

    await deleteExpiredRateLimits(env.DB, now);
    const { results } = await env.DB.prepare('SELECT key, count, reset_at FROM rate_limits').all();
    expect(results).toEqual([{ key: 'edit:u:2', count: 4, reset_at: now + 1 }]);
  });

  it('runs scheduled cleanup without lifting an active login limit', async () => {
    await withEnv({ RATE_LIMIT_LOGIN: '1' }, async () => {
      const headers = { 'cf-connecting-ip': '203.0.113.1' };
      expect((await call('/api/auth/login', { headers })).status).toBe(302);
      await env.DB.prepare("INSERT INTO rate_limits (key, count, reset_at) VALUES ('login:ip:203.0.113.2', 1, 0)").run();

      await worker.scheduled(createScheduledController(), env);
      expect(await env.DB.prepare('SELECT key FROM rate_limits').raw()).toEqual([['login:ip:203.0.113.1']]);
      const blocked = await call('/api/auth/login', { headers });
      expect(blocked.status).toBe(429);
      expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    });
  });

  it('enforces per-user 24h daily and total publish quotas', async () => {
    // 1. Daily publish quota
    await withEnv({ RATE_LIMIT_PUBLISH: '20', AVATAR_DAILY_QUOTA: '2', AVATAR_TOTAL_QUOTA: '10' }, async () => {
      const alice = await login('alice');
      const a1 = await publish(alice, { name: 'd1' });
      await publish(alice, { name: 'd2' });
      const overDaily = await call('/api/avatars', {
        cookie: alice,
        body: { name: 'd3', pack: smallPack(), agreeDisclaimer: true },
      });
      expect(overDaily.status).toBe(429);
      expect(Number(overDaily.headers.get('retry-after'))).toBeGreaterThan(0);

      // Aging a1 past 24h frees daily quota slot.
      await env.DB.prepare('UPDATE avatars SET created_at = ? WHERE id = ?')
        .bind(Date.now() - 25 * 60 * 60 * 1000, a1.id)
        .run();
      expect((await publish(alice, { name: 'd3' })).id).toBeTruthy();
    });

    await resetDb();

    // 2. Total avatar quota per account
    await withEnv({ RATE_LIMIT_PUBLISH: '20', AVATAR_DAILY_QUOTA: '10', AVATAR_TOTAL_QUOTA: '2' }, async () => {
      const alice = await login('alice');
      const a1 = await publish(alice, { name: 't1' });
      await publish(alice, { name: 't2' });
      const overTotal = await call('/api/avatars', {
        cookie: alice,
        body: { name: 't3', pack: smallPack(), agreeDisclaimer: true },
      });
      expect(overTotal.status).toBe(429);
      expect((await json(overTotal)).error.code).toBe('rate_limited');

      // Deleting an existing clean avatar frees total quota.
      expect((await call(`/api/avatars/${a1.id}`, { method: 'DELETE', cookie: alice })).status).toBe(204);
      expect((await publish(alice, { name: 't3' })).id).toBeTruthy();
    });
  });
});

describe('pack CORS', () => {
  it('allows the playground origins and nobody else', async () => {
    const a = await publish(await login('alice'));
    const allowed = await call(a.packUrl, { origin: 'https://bot-avatar.com' });
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://bot-avatar.com');
    expect(allowed.headers.get('vary')).toContain('Origin');

    for (const origin of ['http://localhost:5173', 'http://127.0.0.1:5173']) {
      const dev = await call(a.packUrl, { origin });
      expect(dev.status).toBe(200);
      expect(dev.headers.get('access-control-allow-origin')).toBe(origin);
    }

    const other = await call(a.packUrl, { origin: 'https://evil.example' });
    expect(other.status).toBe(200);
    expect(other.headers.get('access-control-allow-origin')).toBeNull();

    const preflight = await call(a.packUrl, { method: 'OPTIONS', origin: 'https://bot-avatar.com' });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('https://bot-avatar.com');
  });

  it('does not send CORS headers on other endpoints', async () => {
    const res = await call('/api/avatars', { origin: 'https://bot-avatar.com' });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('errors', () => {
  it('answers unknown API paths with the error shape', async () => {
    const res = await call('/api/nope');
    expect(res.status).toBe(404);
    expect(await json(res)).toEqual({ error: { code: 'not_found', message: 'no such API endpoint' } });
  });

  it('keeps the dev login off unless DEV_LOGIN=1 and strictly restricted to loopback hosts', async () => {
    // Even with DEV_LOGIN=1, non-loopback hosts are rejected with 404.
    expect((await call('/api/dev/login', { baseUrl: 'https://gallery.test', body: { login: 'x' } })).status).toBe(404);
    expect((await call('/api/dev/login', { baseUrl: 'https://localhost.evil.com', body: { login: 'x' } })).status).toBe(404);

    // Even on localhost, a non-loopback CF-Connecting-IP header is rejected with 404.
    expect(
      (
        await call('/api/dev/login', {
          baseUrl: 'http://localhost:8787',
          headers: { 'cf-connecting-ip': '203.0.113.5' },
          body: { login: 'x' },
        })
      ).status,
    ).toBe(404);

    // Loopback hosts (localhost and 127.0.0.1) work when DEV_LOGIN=1.
    expect(
      (
        await call('/api/dev/login', {
          baseUrl: 'http://127.0.0.1:8787',
          headers: { 'cf-connecting-ip': '127.0.0.1' },
          body: { login: 'local-user' },
        })
      ).status,
    ).toBe(200);

    // With DEV_LOGIN disabled, even localhost returns 404.
    const prev = env.DEV_LOGIN;
    (env as { DEV_LOGIN?: string }).DEV_LOGIN = undefined;
    try {
      expect((await call('/api/dev/login', { baseUrl: DEV_ORIGIN, body: { login: 'x' } })).status).toBe(404);
    } finally {
      (env as { DEV_LOGIN?: string }).DEV_LOGIN = prev;
    }
  });
});

describe('avatar origin', () => {
  const fan = { isOriginal: false, sourceTag: 'yuru-camp', characterTag: 'nadeshiko' };

  it('rejects missing or inconsistent declarations before storing anything', async () => {
    const cookie = await login('alice');
    for (const fields of [
      {}, { isOriginal: 1 }, { ...fan, sourceTag: '' }, { ...fan, characterTag: null },
      { ...fan, sourceTag: '#Original' }, { ...fan, characterTag: 'a#b' }, { ...fan, tags: ['#ORIGINAL'] },
      { ...fan, tags: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] },
      { isOriginal: true, tags: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] },
    ]) {
      const res = await call('/api/avatars', {
        cookie, body: { name: 'test', pack: smallPack(), agreeDisclaimer: true, ...fields },
      });
      expect(res.status).toBe(400);
      expect((await json(res)).error.code).toBe('bad_request');
    }
    expect((await json(await call('/api/avatars'))).items).toEqual([]);
  });

  it('places identity first on every read and indexes it alongside ordinary tags', async () => {
    const cookie = await login('alice');
    const a = await publish(cookie, { ...fan, sourceTag: '#Yuru Camp', tags: ['z', 'aaa', '#Nadeshiko', 'abc'] });
    const expected = { ...fan, tags: ['yuru-camp', 'nadeshiko', 'aaa', 'abc', 'z'] };
    expect(a).toMatchObject(expected);
    expect(await json(await call(`/api/avatars/${a.id}`))).toMatchObject(expected);
    for (const path of ['/api/avatars?tag=%23Yuru-Camp', '/api/avatars?tag=nadeshiko', '/api/me/avatars']) {
      expect((await json(await call(path, { cookie }))).items).toMatchObject([expected]);
    }
    const b = await publish(cookie, { ...fan, sourceTag: '#NADESHIKO', tags: [] });
    expect(b).toMatchObject({ sourceTag: 'nadeshiko', characterTag: 'nadeshiko', tags: ['nadeshiko'] });
    expect((await json(await call('/api/tags?q=nade'))).tags).toEqual([{ tag: 'nadeshiko', count: 2 }]);
  });

  it('merges partial edits, removes superseded identity and never clears required tags', async () => {
    const cookie = await login('alice');
    const a = await publish(cookie, { ...fan, isOriginal: true, tags: ['aaa'] });
    const path = `/api/avatars/${a.id}`;
    const patch = async (body: unknown) => {
      const res = await call(path, { cookie, method: 'PATCH', body });
      expect(res.status).toBe(200);
      return json<AvatarDetail>(res);
    };
    const original = { isOriginal: true, sourceTag: null, characterTag: null, tags: ['original', 'aaa'] };
    expect(a).toMatchObject(original);
    expect(await patch({ name: 'new' })).toMatchObject(original);
    expect(await patch(fan)).toMatchObject({ ...fan, tags: ['yuru-camp', 'nadeshiko', 'aaa'] });
    expect(await patch({ description: 'new', pack: smallPack() })).toMatchObject(fan);
    expect(await patch({ characterTag: '#Rin' })).toMatchObject({ tags: ['yuru-camp', 'rin', 'aaa'] });
    for (const tags of [null, []]) expect((await patch({ tags })).tags).toEqual(['yuru-camp', 'rin']);
    for (const body of [
      { isOriginal: null }, { sourceTag: null }, { characterTag: '' }, { tags: ['#Original'] },
      { characterTag: 'original' }, { tags: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] },
    ]) {
      expect((await call(path, { cookie, method: 'PATCH', body })).status).toBe(400);
    }
    expect((await json(await call(path))).tags).toEqual(['yuru-camp', 'rin']);
    expect(await patch({ isOriginal: true })).toMatchObject({ ...original, tags: ['original'] });
    expect((await patch({ tags: [] })).tags).toEqual(['original']);
    expect((await call(path, { cookie, method: 'PATCH', body: { isOriginal: false } })).status).toBe(400);
  });

  it('preserves unknown origin on reads and requires a declaration on first edit', async () => {
    const cookie = await login('alice');
    const a = await publish(cookie, { ...fan, tags: ['aaa'] });
    await env.DB.prepare('UPDATE avatars SET is_original = NULL, source_tag = NULL, character_tag = NULL').run();
    const path = `/api/avatars/${a.id}`;
    expect(await json(await call(path))).toMatchObject({
      isOriginal: null, sourceTag: null, characterTag: null, tags: ['aaa', 'nadeshiko', 'yuru-camp'],
    });
    for (const body of [{ name: 'new' }, { tags: [] }]) {
      expect((await call(path, { cookie, method: 'PATCH', body })).status).toBe(400);
    }
    expect(await json(await call(path, { cookie, method: 'PATCH', body: fan }))).toMatchObject({
      ...fan, tags: ['yuru-camp', 'nadeshiko', 'aaa'],
    });
  });
});

describe('tag suggestions', () => {
  const search = async (q: string, limit = 30) =>
    (await json<TagsResponse>(await call(`/api/tags?q=${encodeURIComponent(q)}&limit=${limit}`))).tags;

  it('ranks prefix before frequency, escapes LIKE, and counts published avatars only', async () => {
    const cookie = await login('alice');
    await publish(cookie, { tags: ['a-camp', 'camp_z', 'camp-b', 'camp-a', 'camp-c'] });
    await publish(cookie, { tags: ['a-camp', 'camp-b'] });
    await publish(cookie, { tags: ['a-camp'] });
    for (const status of ['hidden', 'removed']) {
      const a = await publish(cookie, { tags: ['camp-a', 'camp-secret'] });
      await env.DB.prepare('UPDATE avatars SET status = ? WHERE id = ?').bind(status, a.id).run();
    }
    expect(await search(' #ＣＡＭＰ ', 5)).toEqual([
      { tag: 'camp-b', count: 2 }, { tag: 'camp-a', count: 1 }, { tag: 'camp-c', count: 1 },
      { tag: 'camp_z', count: 1 }, { tag: 'a-camp', count: 3 },
    ]);
    expect(await search('Camp B', 1)).toEqual([{ tag: 'camp-b', count: 2 }]);
    expect(await search('_')).toEqual([{ tag: 'camp_z', count: 1 }]);
    expect(await search('%')).toEqual([]);
    expect(await search('\\')).toEqual([]);
    expect(await search('', 1)).toEqual([{ tag: 'a-camp', count: 3 }]);
    expect(await search(' # ')).toEqual((await json(await call('/api/tags'))).tags);
  });

  it('finds tags beyond the first 24 before limiting results', async () => {
    const cookie = await login('alice');
    for (let i = 0; i < 4; i++) {
      await publish(cookie, { tags: Array.from({ length: 6 }, (_, j) => `tag-${i}-${j}`) });
    }
    await publish(cookie, { tags: ['zzz'] });
    expect((await search('', 24)).map(({ tag }) => tag)).not.toContain('zzz');
    expect(await search('#Z', 1)).toEqual([{ tag: 'zzz', count: 1 }]);
  });
});

describe('public avatar search', () => {
  async function ids(q: string, filters: Record<string, string> = {}) {
    const res = await call(`/api/avatars?${new URLSearchParams({ q, ...filters })}`);
    expect(res.status).toBe(200);
    return (await json<AvatarListResponse>(res)).items.map((item) => item.id);
  }

  it('finds names and all kinds of tags once, excluding descriptions and partial exact tags', async () => {
    const alice = await login('alice');
    const avatar = await publish(alice, {
      name: 'Autumn', description: 'secret', isOriginal: false, sourceTag: 'Yuru Camp',
      characterTag: 'Rin', tags: ['camping', 'camp-fire', 'mountain'],
    });
    for (const q of ['tumn', 'mount', 'camp', 'rin', '#rin', '#"Yuru Camp"', 'autumn+#rin camp', '#rin #mountain']) {
      expect(await ids(q)).toEqual([avatar.id]);
    }
    for (const q of ['secret', '#yuru', '#autumn', '#camp', 'autumn winter', '#', '+']) {
      expect(await ids(q)).toEqual([]);
    }
  });

  it('distinguishes absent searches from whitespace-only public queries without changing private lists', async () => {
    const cookie = await login('alice');
    const avatar = await publish(cookie);
    for (const path of ['/api/avatars', '/api/avatars?q=', '/api/me/avatars?q=%20%20']) {
      const page = await json<AvatarListResponse>(await call(path, { cookie }));
      expect(page.items.map(({ id }) => id)).toEqual([avatar.id]);
    }
    for (const q of ['%20%20', '++', '%09%20%2B']) {
      const page = await json<AvatarListResponse>(await call(`/api/avatars?q=${q}`));
      expect(page).toEqual({ items: [], nextCursor: null });
    }
  });

  it('distinguishes conjunctions from literal spaces, plus signs and hash signs', async () => {
    const alice = await login('alice');
    const spaced = await publish(alice, { name: 'A B #abc', tags: [] });
    const plus = await publish(alice, { name: 'A+B', tags: [] });
    const split = await publish(alice, { name: 'A', tags: ['b'] });
    for (const q of ['a b', 'a+b', '++ a  # + b +']) {
      expect((await ids(q)).sort()).toEqual([split.id, plus.id, spaced.id].sort());
    }
    for (const q of ['"a b"', '"a b', '"#abc"', '"#"']) expect(await ids(q)).toEqual([spaced.id]);
    expect(await ids('#abc')).toEqual([]);
    expect(await ids('"A+B"')).toEqual([plus.id]);
    expect(await ids('a '.repeat(8) + 'missing')).toHaveLength(3);
    expect(await ids('a'.padEnd(200, '+') + 'missing')).toHaveLength(3);
    expect(await ids('a'.padEnd(190, '+') + 'missing')).toEqual([]);
  });

  it('treats LIKE metacharacters literally in names and tags', async () => {
    const alice = await login('alice');
    const name = await publish(alice, { name: '100%_\\' });
    const tag = await publish(alice, { name: 'Plain', tags: ['a_b'] });
    await publish(alice, { name: '10000', tags: ['axb'] });
    expect(await ids('%')).toEqual([name.id]);
    expect(await ids('\\')).toEqual([name.id]);
    expect((await ids('_')).sort()).toEqual([tag.id, name.id].sort());
    expect(await ids('#a_b')).toEqual([tag.id]);
    expect(await ids('a_b')).toEqual([tag.id]);
  });

  it('intersects q, author and tag with visibility before paging in either order', async () => {
    const alice = await login('alice');
    const bob = await login('bob');
    const fields = { name: 'Lake', tags: ['blue', 'blues', 'sky'] };
    const a = await publish(alice, fields);
    const b = await publish(alice, fields);
    const c = await publish(alice, fields);
    const now = Date.now();
    await env.DB.batch([a, b, c].map(({ id }, i) =>
      env.DB.prepare('UPDATE avatars SET created_at = ? WHERE id = ?').bind(now - 2 + i, id),
    ));
    await call(`/api/avatars/${a.id}/like`, { method: 'POST', cookie: bob });
    await publish(bob, fields);
    await publish(alice, { ...fields, tags: ['blue'] });
    await publish(alice, { ...fields, tags: ['sky'] });
    for (const status of ['hidden', 'removed']) {
      const other = await publish(alice, fields);
      await env.DB.prepare('UPDATE avatars SET status = ? WHERE id = ?').bind(status, other.id).run();
    }
    for (const sort of ['new', 'popular']) {
      const params = new URLSearchParams({ q: 'lake+blue', tag: 'sky', author: 'ALICE', sort, limit: '2' });
      const page = async () => json<AvatarListResponse>(await call(`/api/avatars?${params}`));
      const first = await page();
      expect(first.items).toHaveLength(2);
      expect(first.nextCursor).toBeTruthy();
      params.set('cursor', first.nextCursor!);
      const last = await page();
      expect(last.nextCursor).toBeNull();
      expect([...first.items, ...last.items].map((item) => item.id)).toEqual(
        sort === 'new' ? [c.id, b.id, a.id] : [a.id, c.id, b.id],
      );
    }
  });

  it('keeps the private list on literal name search', async () => {
    const cookie = await login('alice');
    const a = await publish(cookie, { name: 'A+B', tags: ['snow'] });
    await publish(cookie, { name: 'A B', tags: ['snow'] });
    const mine = async (q: string) =>
      (await json<AvatarListResponse>(await call(`/api/me/avatars?q=${encodeURIComponent(q)}`, { cookie }))).items;
    expect(await mine('A+B')).toMatchObject([{ id: a.id }]);
    expect(await mine('snow')).toEqual([]);
    expect(await mine('#snow')).toEqual([]);
  });
});
