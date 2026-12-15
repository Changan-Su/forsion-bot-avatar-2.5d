// @vitest-environment vue-client
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, type Component } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { Host, renderer } from './renderer';
import type { AvatarListResponse } from '@shared/types';
import { api } from '@/lib/api';
import { setLocale, t } from '@/i18n';
import { authLoaded, user } from '@/stores/auth';
import HomeView from '@/views/HomeView.vue';
import MeView from '@/views/MeView.vue';
import AdminView from '@/views/AdminView.vue';
import EditView from '@/views/EditView.vue';

vi.mock('@/components/TagSearch.vue', () => ({ default: () => null }));
// Keep Vue's transition lifecycle without CSS hooks on the in-memory host.
vi.mock('vue', async (importOriginal) => {
  const vue = await importOriginal<typeof import('vue')>();
  return { ...vue, Transition: vue.BaseTransition };
});

const observers: MockObserver[] = [];
class MockObserver {
  target!: Element;
  disconnect = vi.fn();
  constructor(private callback: IntersectionObserverCallback, public options: IntersectionObserverInit) {}
  observe(target: Element) {
    this.target = target;
    observers.push(this);
  }
  // Also allow delivery of a queued notification after disconnect.
  fire(isIntersecting = true) {
    this.callback([{ target: this.target, isIntersecting } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver);
  }
}

const latest = () => observers.at(-1)!;
const settle = async () => {
  if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
  else await new Promise(resolve => setTimeout(resolve, 0));
  await nextTick();
};

function byTag(node: Host, tag: string, out: Host[] = []): Host[] {
  if (node.tag === tag) out.push(node);
  for (const child of node.children) byTag(child, tag, out);
  return out;
}

function byClass(node: Host, name: string): Host | undefined {
  if (node.props.class?.split(' ').includes(name)) return node;
  for (const child of node.children) {
    const match = byClass(child, name);
    if (match) return match;
  }
}

let unmount: (() => void) | undefined;

async function mount(view: Component = HomeView) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: view }],
  });
  await router.push('/');
  const root = new Host('root');
  const app = renderer.createApp(view).use(router);
  app.mount(root);
  unmount = () => app.unmount();
  await settle();
  return { root, router };
}

function page(id: string, nextCursor: string | null): AvatarListResponse {
  return {
    items: [{
      id, name: id, description: '', tags: [], author: { login: 'artist', avatarUrl: '/artist.jpg' },
      likeCount: 0, packSize: 123, status: 'published', createdAt: '2026-01-01', updatedAt: '2026-01-01',
      thumbUrl: '/thumb', isOriginal: true, sourceTag: null, characterTag: null,
    }],
    nextCursor,
  };
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', MockObserver);
  vi.spyOn(api, 'listTags').mockResolvedValue({ tags: [] });
});

afterEach(() => {
  unmount?.();
  unmount = undefined;
  observers.length = 0;
  authLoaded.value = false;
  user.value = null;
  setLocale('en');
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('home loading', () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it('skips both skeleton and empty state when results arrive before 200ms', async () => {
    const request = Promise.withResolvers<AvatarListResponse>();
    vi.spyOn(api, 'listAvatars').mockReturnValue(request.promise);
    const { root } = await mount();
    expect(byClass(root, 'grid')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(199);
    expect(byClass(root, 'skeleton-card')).toBeUndefined();
    expect(byClass(root, 'empty-state')).toBeUndefined();
    request.resolve(page('fast', null));
    await settle();
    expect(root.find('img', 'fast')).toBeDefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('shows the skeleton at 200ms and keeps it for 400ms from its appearance', async () => {
    const request = Promise.withResolvers<AvatarListResponse>();
    vi.spyOn(api, 'listAvatars').mockReturnValue(request.promise);
    const { root } = await mount();
    await vi.advanceTimersByTimeAsync(199);
    expect(byClass(root, 'skeleton-card')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(byClass(root, 'skeleton-card')).toBeDefined();
    await vi.advanceTimersByTimeAsync(100);
    request.resolve(page('slow', null));
    await vi.advanceTimersByTimeAsync(299);
    expect(byClass(root, 'skeleton-card')).toBeDefined();
    expect(root.find('img', 'slow')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(byClass(root, 'skeleton-card')).toBeUndefined();
    expect(root.find('img', 'slow')).toBeDefined();
  });

  it.each(['sort=popular', 'tag=art', 'author=artist', 'q=cat'])(
    'keeps the same grid busy and inert during a change to %s', async query => {
      const request = Promise.withResolvers<AvatarListResponse>();
      vi.spyOn(api, 'listAvatars').mockResolvedValueOnce(page('old', 'a')).mockReturnValueOnce(request.promise);
      const { root, router } = await mount();
      const grid = byClass(root, 'grid')!;
      await router.push('/?' + query);
      await nextTick();
      expect(grid.props).toMatchObject({ 'aria-busy': true, inert: true });
      await vi.advanceTimersByTimeAsync(750);
      expect(byClass(root, 'grid')).toBe(grid);
      expect(grid.find('img', 'old')).toBeDefined();
      expect(byClass(root, 'skeleton-card')).toBeUndefined();
      request.resolve(page('new', null));
      await settle();
      expect(grid.props).toMatchObject({ 'aria-busy': false, inert: false });
      expect(grid.find('img', 'old')).toBeUndefined();
      expect(grid.find('img', 'new')).toBeDefined();
    },
  );

  it('invalidates both the delay and held results across rapid filter changes', async () => {
    const first = Promise.withResolvers<AvatarListResponse>();
    const second = Promise.withResolvers<AvatarListResponse>();
    const last = Promise.withResolvers<AvatarListResponse>();
    vi.spyOn(api, 'listAvatars')
      .mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(last.promise);
    const { root, router } = await mount();
    await vi.advanceTimersByTimeAsync(150);
    await router.push('/?tag=art');
    await vi.advanceTimersByTimeAsync(199);
    expect(byClass(root, 'skeleton-card')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    const skeleton = byClass(root, 'skeleton-card');
    expect(skeleton).toBeDefined();
    second.resolve(page('held', 'stale'));
    await settle();
    await router.push('/?q=cat');
    await vi.advanceTimersByTimeAsync(500);
    expect(byClass(root, 'skeleton-card')).toBe(skeleton);
    expect(observers).toHaveLength(0);
    last.resolve(page('latest', null));
    await settle();
    expect(root.find('img', 'latest')).toBeDefined();
    first.resolve(page('obsolete', 'stale'));
    await settle();
    expect(root.find('img', 'latest')).toBeDefined();
    expect(observers).toHaveLength(0);
  });

  it('shows the error and then an empty state after retry', async () => {
    vi.spyOn(api, 'listAvatars').mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ items: [], nextCursor: null });
    const { root } = await mount();
    expect(byClass(root, 'empty-state')?.props.role).toBe('alert');
    expect(root.content).toContain('offline');
    root.find('button', t('common.retry'))!.props.onClick();
    await settle();
    expect(root.content).not.toContain('offline');
    expect(root.content).toContain(t('home.emptyTitle'));
  });

  it.each(['delay', 'minimum', 'pagination'])('clears the %s timer on unmount', async phase => {
    const request = Promise.withResolvers<AvatarListResponse>();
    const list = vi.spyOn(api, 'listAvatars');
    if (phase === 'pagination') list.mockResolvedValueOnce(page('first', 'a'));
    list.mockReturnValue(request.promise);
    await mount();
    if (phase === 'minimum') {
      await vi.advanceTimersByTimeAsync(200);
      request.resolve(page('held', null));
    }
    if (phase === 'pagination') latest().fire();
    await settle();
    expect(vi.getTimerCount()).toBe(1);
    unmount!();
    unmount = undefined;
    expect(vi.getTimerCount()).toBe(0);
    request.resolve(page('late', 'next'));
    await settle();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('home pagination', () => {
  it('prefetches once near the bottom, rechecks a tall viewport and stops at the last page', async () => {
    vi.useFakeTimers();
    const pending = Promise.withResolvers<AvatarListResponse>();
    const list = vi.spyOn(api, 'listAvatars')
      .mockResolvedValueOnce(page('first', 'a'))
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(page('last', null));
    const { root } = await mount();
    expect(root.find('button', t('common.loadMore'))).toBeUndefined();
    expect(root.find('img', 'artist')?.props).toMatchObject({
      loading: 'lazy', decoding: 'async', width: '18', height: '18',
    });
    const first = latest();
    expect(first.options.rootMargin).toBe('0px 0px 400px 0px');
    first.fire(false);
    expect(list).toHaveBeenCalledTimes(1);
    first.fire();
    first.fire();
    await settle();
    expect(list).toHaveBeenCalledTimes(2);
    expect(first.disconnect).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(199);
    expect(root.content).not.toContain(t('common.loadingMore'));
    await vi.advanceTimersByTimeAsync(1);
    expect(root.content).toContain(t('common.loadingMore'));
    pending.resolve(page('second', 'b'));
    await settle();
    const second = latest();
    expect(second).not.toBe(first);
    first.fire();
    expect(list).toHaveBeenCalledTimes(2);
    second.fire();
    await settle();
    expect(second.disconnect).toHaveBeenCalledOnce();
    second.fire();
    expect(list.mock.calls.map(([query]) => query?.cursor)).toEqual([undefined, 'a', 'b']);
    expect(root.content).toContain('last');
    expect(root.content).not.toContain(t('common.loadingMore'));
    expect(vi.getTimerCount()).toBe(0);
    expect(observers).toHaveLength(2);
  });

  it('resets for search, filters, sorting and history while discarding stale responses', async () => {
    const stale = Promise.withResolvers<AvatarListResponse>();
    const list = vi.spyOn(api, 'listAvatars')
      .mockResolvedValueOnce(page('original', 'a'))
      .mockReturnValueOnce(stale.promise)
      .mockImplementation(async query => query?.cursor ? page('more', null) : page('filtered', 'next'));
    const { root, router } = await mount();
    latest().fire();
    await router.push('/?tag=art');
    await settle();
    stale.resolve(page('obsolete', null));
    await settle();
    expect(root.content).not.toContain('obsolete');
    expect(root.content).not.toContain('original');
    latest().fire();
    await settle();
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ tag: 'art', cursor: 'next' }));
    for (const path of ['/?q=cat', '/?q=cat&sort=popular']) {
      const prev = latest();
      await router.push(path);
      await settle();
      expect(prev.disconnect).toHaveBeenCalledOnce();
      expect(latest()).not.toBe(prev);
      expect(list.mock.calls.at(-1)![0]?.cursor).toBeUndefined();
    }
    latest().fire();
    await settle();
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'cat', sort: 'popular', cursor: 'next' }));
    for (const [step, sort] of [[-1, 'new'], [1, 'popular']] as const) {
      router.go(step);
      await settle();
      expect(list.mock.calls.at(-1)![0]?.cursor).toBeUndefined();
      latest().fire();
      await settle();
      expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'cat', sort, cursor: 'next' }));
    }
  });

  it.each(['en', 'zh'] as const)('pauses on failure until retry and resumes (%s)', async (lang) => {
    setLocale(lang);
    const list = vi.spyOn(api, 'listAvatars')
      .mockResolvedValueOnce(page('first', 'a'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(page('second', 'b'))
      .mockResolvedValueOnce(page('last', null));
    const { root } = await mount();
    const first = latest();
    first.fire();
    await settle();
    expect(root.content).toContain('offline');
    first.fire();
    expect(list).toHaveBeenCalledTimes(2);
    expect(observers).toHaveLength(1);
    root.find('button', t('common.retry'))!.props.onClick();
    await settle();
    expect(root.content).not.toContain('offline');
    latest().fire();
    await settle();
    expect(list.mock.calls.map(([query]) => query?.cursor)).toEqual([undefined, 'a', 'a', 'b']);
  });

  it('falls back to a button when the observer API is unavailable', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    const list = vi.spyOn(api, 'listAvatars')
      .mockResolvedValueOnce(page('first', 'a'))
      .mockResolvedValueOnce(page('last', null));
    const { root } = await mount();
    root.find('button', t('common.loadMore'))!.props.onClick();
    await settle();
    expect(list).toHaveBeenCalledTimes(2);
    expect(root.content).toContain('last');
    expect(root.find('button', t('common.loadMore'))).toBeUndefined();
  });

  it('disconnects on unmount and ignores queued callbacks', async () => {
    const list = vi.spyOn(api, 'listAvatars').mockResolvedValue(page('first', 'a'));
    await mount();
    const observer = latest();
    unmount!();
    unmount = undefined;
    expect(observer.disconnect).toHaveBeenCalledOnce();
    observer.fire();
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('stops re-observing when a page repeats its cursor', async () => {
    const list = vi.spyOn(api, 'listAvatars')
      .mockResolvedValueOnce(page('first', 'a'))
      .mockResolvedValueOnce(page('second', 'a'));
    await mount();
    latest().fire();
    await settle();
    expect(latest().disconnect).toHaveBeenCalledOnce();
    expect(observers).toHaveLength(1);
    expect(list).toHaveBeenCalledTimes(2);
  });
});

describe('manual pagination', () => {
  const account = { login: 'admin', avatarUrl: null, banned: false, bannedAt: null, banReason: null };
  beforeEach(() => {
    authLoaded.value = true;
    user.value = { ...account, isAdmin: true };
  });

  it('keeps the button and lazy, async thumbnails on my avatars', async () => {
    const list = vi.spyOn(api, 'listMyAvatars')
      .mockResolvedValueOnce(page('first', 'next'))
      .mockResolvedValueOnce(page('last', null));
    const { root } = await mount(MeView);
    expect(root.find('img')?.props).toMatchObject({ loading: 'lazy', decoding: 'async' });
    expect(observers).toHaveLength(0);
    root.find('button', t('common.loadMore'))!.props.onClick();
    await settle();
    expect(list).toHaveBeenLastCalledWith('next', 24);
  });

  it('keeps the button on admin reports', async () => {
    const author = { ...account, id: 1 };
    const list = vi.spyOn(api, 'listReports')
      .mockResolvedValueOnce({
        items: [{
          id: 1, status: 'open', reason: 'other', detail: '', createdAt: '2026-01-01',
          avatarRevision: 1, reporter: author, avatar: { id: '1', name: 'A', status: 'published', author },
        }],
        nextCursor: 'next',
      })
      .mockResolvedValueOnce({ items: [], nextCursor: null });
    const { root } = await mount(AdminView);
    expect(observers).toHaveLength(0);
    root.find('button', t('common.loadMore'))!.props.onClick();
    await settle();
    expect(list).toHaveBeenLastCalledWith('open', 'next', 50);
  });
});

describe('empty state publishing actions', () => {
  it('shows only clear filters in the filtered-empty home state', async () => {
    vi.spyOn(api, 'listAvatars').mockResolvedValue({ items: [], nextCursor: null });
    const { root, router } = await mount();
    await router.push('/?tag=art');
    await settle();
    const empty = byClass(root, 'empty-state')!;
    const buttons = byTag(empty, 'button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0].content).toContain(t('home.clearFilters'));
    expect(byClass(root, 'hero-cta')).toBeDefined();
    expect(byClass(root, 'clear-filters-btn')).toBeDefined();
  });

  it('shows a single publish action when the unfiltered catalog is empty', async () => {
    vi.spyOn(api, 'listAvatars').mockResolvedValue({ items: [], nextCursor: null });
    const { root } = await mount();
    const empty = byClass(root, 'empty-state')!;
    expect(byTag(empty, 'button')).toHaveLength(0);
    expect(byTag(empty, 'a').map(a => a.content.trim())).toEqual([t('home.publishCta')]);
    expect(byClass(root, 'hero-cta')).toBeUndefined();
    expect(byTag(root, 'a').filter(a => a.content.includes(t('home.publishCta')))).toHaveLength(1);
  });

  it('keeps the hero publish action when the catalog has avatars', async () => {
    vi.spyOn(api, 'listAvatars').mockResolvedValue(page('first', null));
    const { root } = await mount();
    expect(byClass(root, 'hero-cta')).toBeDefined();
    expect(byClass(root, 'empty-state')).toBeUndefined();
  });

  it('shows only the empty-state publish action on an empty My Avatars list', async () => {
    authLoaded.value = true;
    user.value = { login: 'artist', avatarUrl: null, isAdmin: false, banned: false, bannedAt: null, banReason: null };
    vi.spyOn(api, 'listMyAvatars').mockResolvedValue({ items: [], nextCursor: null });
    const { root } = await mount(MeView);
    expect(byClass(root, 'page-head')?.find('a', t('me.publishNew'))).toBeUndefined();
    const empty = byClass(root, 'empty-state')!;
    expect(byTag(empty, 'a').map(a => a.content.trim())).toEqual([t('me.publishNew')]);
    expect(byTag(root, 'a').filter(a => a.content.includes(t('me.publishNew')))).toHaveLength(1);
  });

  it('keeps the header publish action on a populated My Avatars list', async () => {
    authLoaded.value = true;
    user.value = { login: 'artist', avatarUrl: null, isAdmin: false, banned: false, bannedAt: null, banReason: null };
    vi.spyOn(api, 'listMyAvatars').mockResolvedValue(page('first', null));
    const { root } = await mount(MeView);
    expect(byClass(root, 'page-head')?.find('a', t('me.publishNew'))).toBeDefined();
    expect(byClass(root, 'empty-state')).toBeUndefined();
  });

  it.each([
    ['en', 'Sign in to edit'],
    ['zh', '登录后即可编辑角色'],
  ] as const)('uses the edit sign-in title when signed out (%s)', async (lang, expected) => {
    setLocale(lang);
    authLoaded.value = true;
    user.value = null;
    vi.spyOn(api, 'getAvatar').mockRejectedValue(new Error('unused'));
    const { root } = await mount(EditView);
    expect(t('edit.signInTitle')).toBe(expected);
    expect(t('publish.signInTitle')).not.toBe(expected);
    expect(root.content).toContain(expected);
  });
});
