import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createMemoryHistory, createRouter } from 'vue-router';
import { DEFAULT_THEME_STORAGE_KEY, useTheme } from '@bot-avatar/ui/theme';
import UserMenu from '@/components/UserMenu.vue';
import SiteLogo from '@/components/SiteLogo.vue';
import { buildPlaygroundImportUrl, buildPlaygroundOrigins, normalizeOrigin } from '@/config';
import { en } from '@/i18n/en';
import { zh } from '@/i18n/zh';
import { formatBytes, setLocale, t } from '@/i18n';
import {
  MAKER_MSG_TYPE,
  clearPendingPack,
  loadPendingPack,
  savePendingPack,
  startMakerBridge,
} from '@/lib/maker-bridge';
import { avatarStatusTone, reportStatusTone } from '@/lib/status';
import { createGalleryRouter, routes } from '@/router';
import { banReason, isBanned, user } from '@/stores/auth';
import PrivacyView from '@/views/PrivacyView.vue';
import TermsView from '@/views/TermsView.vue';
import type { AvatarPack } from '@shared/types';

function tinyWebp(): string {
  const bytes = new Uint8Array(36);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  bytes.set([0x57, 0x45, 0x42, 0x50], 8);
  return `data:image/webp;base64,${btoa(String.fromCharCode(...bytes))}`;
}

function validPack(name = 'TestBot'): AvatarPack {
  return {
    format: 'bot-avatar-pack',
    version: 1,
    name,
    rig: { head: { x: 0.5, y: 0.5 } },
    layers: { face: tinyWebp(), flat: tinyWebp() },
  };
}

function flattenKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') {
      keys.push(...flattenKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe('config helpers', () => {
  it('normalizes valid http(s) origins and rejects invalid ones', () => {
    expect(normalizeOrigin('https://bot-avatar.com/foo/bar')).toBe('https://bot-avatar.com');
    expect(normalizeOrigin('http://localhost:5173/')).toBe('http://localhost:5173');
    expect(normalizeOrigin('javascript:alert(1)')).toBeNull();
    expect(normalizeOrigin('not a url')).toBeNull();
  });

  it('builds playground origins whitelist cleanly for prod vs dev', () => {
    expect(buildPlaygroundOrigins('https://bot-avatar.com', undefined, false)).toEqual([
      'https://bot-avatar.com',
    ]);
    expect(buildPlaygroundOrigins('https://bot-avatar.com', 'https://staging.bot-avatar.com/', false)).toEqual([
      'https://bot-avatar.com',
      'https://staging.bot-avatar.com',
    ]);
    const devList = buildPlaygroundOrigins('https://bot-avatar.com', undefined, true);
    expect(devList).toContain('https://bot-avatar.com');
    expect(devList).toContain('http://localhost:5173');
    expect(devList).toContain('http://127.0.0.1:5173');
  });

  it('builds hash-routed playground import URL with encoded absolute pack URL', () => {
    const url = buildPlaygroundImportUrl('abc_123', 'https://gallery.bot-avatar.com', 'https://bot-avatar.com');
    expect(url).toBe(
      'https://bot-avatar.com/#/import?pack=https%3A%2F%2Fgallery.bot-avatar.com%2Fapi%2Favatars%2Fabc_123%2Fpack',
    );
  });
});

describe('i18n coverage', () => {
  it('has identical keys in en and zh dictionaries with non-empty values', () => {
    const enKeys = flattenKeys(en as unknown as Record<string, unknown>);
    const zhKeys = flattenKeys(zh as unknown as Record<string, unknown>);
    expect(zhKeys).toEqual(enKeys);
    for (const key of enKeys) {
      setLocale('en');
      expect(t(key).length, `en:${key}`).toBeGreaterThan(0);
      setLocale('zh');
      expect(t(key).length, `zh:${key}`).toBeGreaterThan(0);
    }
  });

  it('interpolates parameters and switches locales reactively', () => {
    setLocale('en');
    expect(t('home.likesLabel', { count: 7 })).toBe('7 likes');
    setLocale('zh');
    expect(t('home.likesLabel', { count: 7 })).toBe('7 次点赞');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
  });
});

describe('maker postMessage bridge & sessionStorage staging', () => {
  const store = new Map<string, string>();
  const listeners: ((e: MessageEvent) => void)[] = [];
  const origWindow = globalThis.window;
  const origSession = globalThis.sessionStorage;

  function installMockBrowser(opener: { postMessage: ReturnType<typeof vi.fn> } | null) {
    store.clear();
    listeners.length = 0;
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        opener,
        addEventListener: (_type: string, fn: (e: MessageEvent) => void) => listeners.push(fn),
        removeEventListener: (_type: string, fn: (e: MessageEvent) => void) => {
          const idx = listeners.indexOf(fn);
          if (idx >= 0) listeners.splice(idx, 1);
        },
      },
    });
  }

  afterEach(() => {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: origWindow });
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: origSession });
  });

  it('sends ready to opener with * and accepts pack only from allowed origins', () => {
    const opener = { postMessage: vi.fn() };
    installMockBrowser(opener);

    const onPack = vi.fn();
    const onInvalidPack = vi.fn();
    const bridge = startMakerBridge({
      fromMaker: true,
      onPack,
      onInvalidPack,
      allowedOrigin: (o) => o === 'https://bot-avatar.com',
    });

    expect(bridge.waiting).toBe(true);
    expect(opener.postMessage).toHaveBeenCalledWith(
      { type: MAKER_MSG_TYPE, step: 'ready' },
      '*',
    );

    // Message from disallowed origin must be ignored
    const pack = validPack('Nadeshiko');
    listeners[0]({
      origin: 'https://evil.example',
      source: opener,
      data: { type: MAKER_MSG_TYPE, step: 'pack', pack },
    } as unknown as MessageEvent);
    expect(onPack).not.toHaveBeenCalled();

    // Message from allowed origin is accepted and persisted to sessionStorage
    listeners[0]({
      origin: 'https://bot-avatar.com',
      source: opener,
      data: { type: MAKER_MSG_TYPE, step: 'pack', pack },
    } as unknown as MessageEvent);
    expect(onPack).toHaveBeenCalledTimes(1);
    expect(onPack.mock.calls[0][0].pack.name).toBe('Nadeshiko');

    // Simulates returning from GitHub OAuth login (opener lost)
    const restored = loadPendingPack();
    expect(restored?.pack.name).toBe('Nadeshiko');
    clearPendingPack();
    expect(loadPendingPack()).toBeNull();
  });

  it('reports invalid packs from allowed origin without saving', () => {
    const opener = { postMessage: vi.fn() };
    installMockBrowser(opener);

    const onPack = vi.fn();
    const onInvalidPack = vi.fn();
    startMakerBridge({
      fromMaker: true,
      onPack,
      onInvalidPack,
      allowedOrigin: (o) => o === 'https://bot-avatar.com',
    });

    listeners[0]({
      origin: 'https://bot-avatar.com',
      source: opener,
      data: { type: MAKER_MSG_TYPE, step: 'pack', pack: { format: 'wrong' } },
    } as unknown as MessageEvent);

    expect(onPack).not.toHaveBeenCalled();
    expect(onInvalidPack).toHaveBeenCalledTimes(1);
    expect(loadPendingPack()).toBeNull();
  });

  it('does nothing when not opened from maker or without opener', () => {
    installMockBrowser(null);
    const bridge = startMakerBridge({
      fromMaker: true,
      onPack: vi.fn(),
      onInvalidPack: vi.fn(),
    });
    expect(bridge.waiting).toBe(false);

    expect(savePendingPack(JSON.stringify(validPack('Staged')))).toBe(true);
    expect(loadPendingPack()?.pack.name).toBe('Staged');
  });
});

describe('@bot-avatar/ui integration and moderation helpers', () => {
  it('renders a static logo on the server without loading the browser-only textures', async () => {
    const app = createSSRApp(SiteLogo);
    app.use(createGalleryRouter(createMemoryHistory()));
    const html = await renderToString(app);
    expect(html).toContain('rin-logo.webp');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('<bot-avatar');
  });

  afterEach(() => {
    user.value = null;
  });

  it('uses shared bot-avatar:theme storage key safely in Node environment', () => {
    const ctrl = useTheme();
    expect(ctrl.storageKey).toBe(DEFAULT_THEME_STORAGE_KEY);
    expect(ctrl.storageKey).toBe('bot-avatar:theme');
    expect(['light', 'dark']).toContain(ctrl.theme.value);
  });

  it('maps avatar and report statuses to UiBadge tones', () => {
    expect(avatarStatusTone('published')).toBe('success');
    expect(avatarStatusTone('hidden')).toBe('warn');
    expect(avatarStatusTone('removed')).toBe('danger');
    expect(reportStatusTone('open')).toBe('warn');
    expect(reportStatusTone('resolved')).toBe('success');
    expect(reportStatusTone('dismissed')).toBe('neutral');
  });

  it('exposes reactive banned state and reason from auth store', () => {
    expect(isBanned.value).toBe(false);
    expect(banReason.value).toBeNull();
    user.value = {
      login: 'spammer',
      avatarUrl: null,
      isAdmin: false,
      banned: true,
      bannedAt: '2026-12-13T00:00:00.000Z',
      banReason: 'Repeated policy violations',
    };
    expect(isBanned.value).toBe(true);
    expect(banReason.value).toBe('Repeated policy violations');
  });
});

describe('header account menu', () => {
  it.each([false, true])('starts collapsed and gates moderation (isAdmin=%s)', async (isAdmin) => {
    const app = createSSRApp(UserMenu, {
      user: { login: 'alice', avatarUrl: null, isAdmin, banned: false, bannedAt: null, banReason: null },
      signingOut: false,
    });
    app.use(createGalleryRouter(createMemoryHistory()));
    const html = await renderToString(app);
    const panelId = html.match(/aria-controls="([^"]+)"/)?.[1];

    expect(html).toContain('aria-expanded="false"');
    expect(panelId).toBeTruthy();
    expect(html).toContain(`id="${panelId}"`);
    expect(html).toContain('href="/me"');
    expect(html.includes('href="/admin"')).toBe(isAdmin);
    expect(html).toContain(t('site.signOut'));
  });
});

describe('OAuth legal routes (/terms, /privacy, and legacy /rules redirect)', () => {
  it('registers /terms and /privacy routes with document title metadata', () => {
    const galleryRouter = createGalleryRouter(createMemoryHistory());

    const terms = galleryRouter.resolve('/terms');
    expect(terms.name).toBe('terms');
    expect(terms.meta.titleKey).toBe('terms.title');

    const privacy = galleryRouter.resolve('/privacy');
    expect(privacy.name).toBe('privacy');
    expect(privacy.meta.titleKey).toBe('privacy.title');
  });

  it('redirects legacy /rules path to /terms', async () => {
    const stubRoutes = routes.map((r) =>
      'redirect' in r && r.redirect ? r : { ...r, component: { render: () => null } },
    );
    const navRouter = createRouter({
      history: createMemoryHistory(),
      routes: stubRoutes,
    });

    await navRouter.push('/rules');
    expect(navRouter.currentRoute.value.path).toBe('/terms');
    expect(navRouter.currentRoute.value.name).toBe('terms');
  });

  it('replaces legacy rules dictionary entries with bilingual terms and privacy sections', () => {
    expect('rules' in en).toBe(false);
    expect('footerRules' in en.site).toBe(false);
    expect('subtitle' in en.terms).toBe(false);
    expect('switchPrivacy' in en.terms).toBe(false);
    expect('subtitle' in en.privacy).toBe(false);
    expect('switchTerms' in en.privacy).toBe(false);
    expect('backHome' in en.common).toBe(true);
    expect('publishCta' in en.home).toBe(true);

    setLocale('en');
    expect(t('site.footerTerms')).toBe('Terms of Service');
    expect(t('site.footerPrivacy')).toBe('Privacy Policy');
    expect(t('publish.disclaimerTermsLink')).toBe('Terms of Service');
    expect(t('publish.disclaimerPrivacyLink')).toBe('Privacy Policy');
    expect(t('privacy.s1Body')).toContain('empty OAuth scope');

    setLocale('zh');
    expect(t('site.footerTerms')).toBe('服务条款');
    expect(t('site.footerPrivacy')).toBe('隐私政策');
    expect(t('publish.disclaimerTermsLink')).toBe('服务条款');
    expect(t('publish.disclaimerPrivacyLink')).toBe('隐私政策');
  });

  it('discloses stored data, expiry and editing rights in both languages', () => {
    for (const { privacy } of [en, zh]) {
      for (const field of ['is_original', 'source_tag', 'character_tag', 'content_version']) {
        expect(privacy.s2Body).toContain(field);
      }
      for (const item of [
        'gallery_session', 'gallery_oauth_state', 'HttpOnly', 'SameSite=Lax',
        'bot-avatar:theme', 'gallery-locale', 'bot-avatar-gallery:pending-maker-pack',
      ]) {
        expect(privacy.s3Body).toContain(item);
      }
      expect(privacy.s4Body).toContain('rate_limits');
    }
    expect(zh.privacy.s4Body).toContain('过期后 24 小时内');
    expect(en.privacy.s4Body).toContain('within 24 hours of expiry');
    expect(zh.terms.s5Body).toContain('作者可以修改，但不能自行删除');
    expect(en.terms.s5Body).toContain('can edit it but cannot delete it');
  });

  it.each([
    ['zh', '最近更新：2026 年 12 月 15 日'],
    ['en', 'Last updated: December 15, 2026'],
  ] as const)('renders cardless legal pages with the revision date under each %s title', async (locale, updated) => {
    setLocale(locale);
    const privacyHtml = await renderToString(createSSRApp(PrivacyView));
    const termsHtml = await renderToString(createSSRApp(TermsView));

    for (const [html, title] of [[privacyHtml, t('privacy.title')], [termsHtml, t('terms.title')]]) {
      expect(html).toMatch(new RegExp('<h1[^>]*>' + title + '</h1>\\s*<p[^>]*class="updated"[^>]*>' + updated + '</p>'));
      expect(html).toContain('<article');
      expect(html).toContain('class="prose"');
      expect(html).not.toContain('class="card');
      expect(html).not.toContain('<footer');
      expect(html).not.toContain('<section');
      expect(html).not.toContain('<button');
      expect(html).not.toContain('<a ');
      expect(html).not.toContain(t('common.backHome'));
      expect((html.match(/<h2[\s>]/g) ?? []).length).toBe(5);
    }

    if (locale === 'en') expect(privacyHtml).toContain('1. GitHub OAuth Sign-In &amp; Account Data');
  });
});
