// @vitest-environment vue-client
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRenderer, markRaw, nextTick, type Component } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import type { AvatarListResponse } from '@shared/types';
import { api } from '@/lib/api';
import { setLocale, t } from '@/i18n';
import { authLoaded, user } from '@/stores/auth';
import HomeView from '@/views/HomeView.vue';
import MeView from '@/views/MeView.vue';
import AdminView from '@/views/AdminView.vue';

vi.mock('@/components/TagSearch.vue', () => ({ default: () => null }));

// The web suite runs in Node. Mount the actual views with a small in-memory
// renderer so template refs, conditional branches and unmount hooks all run.
class Host {
  parent: Host | null = null;
  children: Host[] = [];
  props: Record<string, any> = {};
  constructor(public tag: string, public text = '') { markRaw(this); }
  get content(): string { return this.text + this.children.map(child => child.content).join(''); }
  find(tag: string, label?: string): Host | undefined {
    if (this.tag === tag && (!label || (this.props.alt ?? this.content.trim()) === label)) return this;
    for (const child of this.children) {
      const match = child.find(tag, label);
      if (match) return match;
    }
  }
}

const renderer = createRenderer<Host, Host>({
  createElement: tag => new Host(tag),
  createText: text => new Host('#text', text),
  createComment: () => new Host('#comment'),
  patchProp(el, key, _, value) { el.props[key] = value; },
  setText(el, text) { el.text = text; },
  setElementText(el, text) { el.children = []; el.text = text; },
  parentNode: el => el.parent,
  nextSibling: el => el.parent?.children[el.parent.children.indexOf(el) + 1] ?? null,
  insert(el, parent, anchor) {
    el.parent = parent;
    parent.children.splice(anchor ? parent.children.indexOf(anchor) : parent.children.length, 0, el);
  },
  remove(el) {
    if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1);
    el.parent = null;
  },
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
  await new Promise(resolve => setTimeout(resolve, 0));
  await nextTick();
};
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('home pagination', () => {
  it('prefetches once near the bottom, rechecks a tall viewport and stops at the last page', async () => {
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
    expect(root.content).toContain(t('common.loadingMore'));
    expect(first.disconnect).toHaveBeenCalledOnce();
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
