import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSSRApp, effectScope, h, nextTick, ref } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createMemoryHistory, createRouter } from 'vue-router';
import AvatarTags from '@/components/AvatarTags.vue';
import HomeView from '@/views/HomeView.vue';
import { api } from '@/lib/api';
import { t } from '@/i18n';
import { useHomeFilters } from '@/lib/home-filters';
import { checkDraft, chooseOrigin, draftIdentity, tagDraft, tagsChanged } from '@/lib/avatar-tags';
import { useTagSuggestions } from '@/lib/tag-suggestions';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('publish and edit tag fields', () => {
  const fan = {
    isOriginal: false, sourceTag: 'yuru-camp', characterTag: 'rin',
    tags: ['yuru-camp', 'rin', 'art', 'pixel'],
  };

  it('requires an explicit choice on publish and both fields for fan works', async () => {
    const draft = tagDraft();
    expect(checkDraft(draft).ok).toBe(false);
    const html = await renderToString(h(AvatarTags, { modelValue: draft }));
    expect(html.match(/type="radio"/g)).toHaveLength(2);
    expect(html).not.toContain('checked');
    chooseOrigin(draft, false);
    draft.sourceTag = '#Yuru Camp';
    expect(checkDraft(draft).ok).toBe(false);
    draft.characterTag = 'bad#tag';
    expect(draftIdentity(draft)).toEqual(['yuru-camp']);
    expect(checkDraft(draft).ok).toBe(false);
    draft.characterTag = '#Rin';
    expect(checkDraft(draft)).toMatchObject({ ok: true, value: { tags: ['yuru-camp', 'rin'] } });
  });

  it('keeps SVG prefixes on just the two fan fields for empty, typed and restored values', async () => {
    const draft = tagDraft();
    chooseOrigin(draft, false);
    for (const modelValue of [draft, { ...draft, sourceTag: 'yu' }, tagDraft(fan)]) {
      const html = await renderToString(h(AvatarTags, { modelValue }));
      const prefixed = html.matchAll(/<svg[^>]*hash-prefix[^>]*><path[^>]*><\/svg><input[^>]*placeholder="([^"]+)"/g);
      expect(Array.from(prefixed, (match) => match[1])).toEqual(['yuru-camp', 'nadeshiko']);
    }
  });

  it('restores explicit roles, keeps ordinary tags, and distinguishes a role swap from reordering', async () => {
    const draft = tagDraft(fan);
    expect(draft.tags).toEqual(['art', 'pixel']);
    const html = await renderToString(h(AvatarTags, { modelValue: draft }));
    expect(html.match(/role="combobox"/g)).toHaveLength(3);
    expect(html).toContain('value="yuru-camp"');
    expect(html).toContain('value="rin"');
    expect(html).toContain('#pixel');
    draft.tags.reverse();
    const checked = checkDraft(draft);
    if (!checked.ok) throw new Error(checked.message);
    expect(tagsChanged(fan, checked.value)).toBe(false);
    expect(tagsChanged({ ...fan, sourceTag: 'rin', characterTag: 'yuru-camp' }, checked.value)).toBe(true);
  });

  it('separates locked tags from extras through mode switches, including namesake works', () => {
    const draft = tagDraft(fan);
    chooseOrigin(draft, true);
    expect(checkDraft(draft)).toMatchObject({
      ok: true, value: { sourceTag: null, characterTag: null, tags: ['original', 'art', 'pixel'] },
    });
    chooseOrigin(draft, false);
    expect(draft.tags).toEqual(['art', 'pixel']);
    expect(checkDraft(draft).ok).toBe(false);
    draft.sourceTag = '#Art';
    draft.characterTag = 'art';
    expect(draftIdentity(draft)).toEqual(['art']);
    expect(checkDraft(draft)).toMatchObject({ ok: true, value: { tags: ['art', 'pixel'] } });
    chooseOrigin(draft, true);
    expect(draft.tags).toEqual(['pixel']);
  });

  it('only prefills legacy original tags and saves the declaration even with identical tags', () => {
    const legacy = { isOriginal: null, sourceTag: null, characterTag: null, tags: ['art', 'oc'] };
    expect(tagDraft(legacy).isOriginal).toBeNull();
    legacy.tags.push('original');
    const draft = tagDraft(legacy);
    expect(draft.isOriginal).toBe(true);
    expect(draft.tags).toEqual(['art', 'oc']);
    const checked = checkDraft(draft);
    if (!checked.ok) throw new Error(checked.message);
    expect(tagsChanged(legacy, checked.value)).toBe(true);
  });

  it('includes uncommitted comma-separated input and blocks invalid or excessive tags', () => {
    const draft = tagDraft(fan);
    draft.pending = '#Yuru Camp，#camp,雪\nArt';
    expect(checkDraft(draft)).toMatchObject({
      ok: true, value: { tags: ['yuru-camp', 'rin', 'art', 'pixel', 'camp', '雪'] },
    });
    for (const text of ['#Original', 'x#y', '1,2,3,4,5']) {
      draft.pending = text;
      expect(checkDraft(draft).ok).toBe(false);
    }
  });
});

describe('existing tag search', () => {
  it('keeps the hot list URL and encodes tag queries separately from the limit', async () => {
    const fetch = vi.fn(async () => Response.json({ tags: [] }));
    vi.stubGlobal('fetch', fetch);
    await api.listTags();
    await api.listTags(8, '#Yuru Camp');
    expect(fetch).toHaveBeenCalledWith('/api/tags?limit=30', expect.anything());
    expect(fetch).toHaveBeenCalledWith('/api/tags?limit=8&q=%23Yuru+Camp', expect.anything());
  });

  it('debounces input, pauses during composition and ignores results after a new query or blur', async () => {
    vi.useFakeTimers();
    const old = Promise.withResolvers<Awaited<ReturnType<typeof api.listTags>>>();
    const fresh = { tags: [{ tag: '抚子', count: 3 }] };
    const list = vi.spyOn(api, 'listTags').mockReturnValueOnce(old.promise).mockResolvedValue(fresh);
    const query = ref('fu');
    const scope = effectScope();
    const search = scope.run(() => useTagSuggestions(query, {}, vi.fn()))!;
    search.open.value = true;
    search.composing.value = true;
    await nextTick();
    await vi.advanceTimersByTimeAsync(300);
    expect(list).not.toHaveBeenCalled();
    search.composing.value = false;
    query.value = '抚';
    await nextTick();
    await vi.advanceTimersByTimeAsync(210);
    expect(list).toHaveBeenCalledTimes(1);
    query.value = '抚z';
    await nextTick();
    await vi.advanceTimersByTimeAsync(100);
    query.value = '抚子';
    await nextTick();
    await vi.advanceTimersByTimeAsync(210);
    expect(list).toHaveBeenCalledTimes(2);
    expect(list).toHaveBeenLastCalledWith(12, '抚子');
    old.resolve({ tags: [{ tag: '抚', count: 1 }] });
    await old.promise;
    expect(search.options.value).toEqual(fresh.tags);
    search.open.value = false;
    await nextTick();
    expect(search.options.value).toEqual([]);
    scope.stop();
  });

  it('renders a normalized active chip for a tag outside the hot list and filters by it', async () => {
    const list = vi.spyOn(api, 'listAvatars').mockResolvedValue({ items: [], nextCursor: null });
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: HomeView }, { path: '/publish', component: HomeView }],
    });
    await router.push({ path: '/', query: { tag: '#Rare Tag', q: 'abc' } });
    const html = await renderToString(createSSRApp(HomeView).use(router));
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ tag: 'rare-tag', q: 'abc' }));
    expect(html.match(/<input\b/g)).toHaveLength(1);
    expect(html).toContain('role="combobox"');
    expect(html).toContain('search-prefix');
    expect(html).toContain('clear-search');
    expect(html).not.toContain('type="submit"');
    expect(html).toContain(t('home.allTags'));
    expect(html).not.toContain('hash-prefix');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('#rare-tag');
  });

  it('ignores IME Enter, skips selected tags and completes only the last word', async () => {
    vi.useFakeTimers();
    const list = vi.spyOn(api, 'listTags').mockResolvedValue({
      tags: [{ tag: 'snow', count: 4 }, { tag: 'spring', count: 2 }, { tag: 'summer', count: 1 }],
    });
    const scope = effectScope();
    const commit = vi.fn();
    const search = scope.run(() => useTagSuggestions(ref('art,s'), { multiple: true, exclude: ['snow'] }, commit))!;
    search.open.value = true;
    await nextTick();
    await vi.advanceTimersByTimeAsync(210);
    expect(list).toHaveBeenCalledWith(12, 's');
    expect(search.options.value.map(({ tag }) => tag)).toEqual(['spring', 'summer']);
    const preventDefault = vi.fn();
    const press = (key: string, isComposing = false) =>
      search.onKeydown({ key, isComposing, preventDefault } as KeyboardEvent);
    press('Enter', true);
    expect(preventDefault).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    press('ArrowDown');
    press('ArrowUp');
    press('Enter');
    expect(commit).toHaveBeenCalledExactlyOnceWith('art,summer');
    expect(search.open.value).toBe(false);
    scope.stop();
  });
});

describe('home search', () => {
  async function home(url = '/') {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: HomeView }, { path: '/publish', component: HomeView }],
    });
    await router.push(url);
    const scope = effectScope();
    const filters = scope.run(() => useHomeFilters(router))!;
    const submit = vi.fn(filters.submitSearch);
    const search = scope.run(() => useTagSuggestions(filters.searchInput, { avatarSearch: true }, vi.fn(), submit))!;
    const press = (key: string, isComposing = false) =>
      search.onKeydown({ key, isComposing, preventDefault: vi.fn() } as KeyboardEvent);
    const type = async (value: string) => {
      filters.searchInput.value = value;
      search.open.value = true;
      await nextTick();
      await vi.advanceTimersByTimeAsync(210);
    };
    return { router, scope, filters, submit, search, press, type };
  }

  it('renders one empty field without a submit button or inactive all-tags chip', async () => {
    vi.spyOn(api, 'listAvatars').mockResolvedValue({ items: [], nextCursor: null });
    const { router, scope } = await home();
    const html = await renderToString(createSSRApp(HomeView).use(router));
    expect(html.match(/<input\b/g)).toHaveLength(1);
    expect(html).toContain(t('home.searchPlaceholder'));
    expect(html).not.toContain('type="submit"');
    expect(html).not.toContain('clear-search');
    expect(html).not.toContain(t('home.allTags'));
    scope.stop();
  });

  it('submits the full draft on plain Enter even with suggestions, no match or a lookup failure', async () => {
    vi.useFakeTimers();
    vi.spyOn(api, 'listTags')
      .mockResolvedValueOnce({ tags: [{ tag: 'camp', count: 2 }] })
      .mockResolvedValueOnce({ tags: [] })
      .mockRejectedValueOnce(new Error('offline'));
    const { scope, type, press, submit, search, router } = await home();
    for (const draft of ['a+#ca', 'none', 'offline']) {
      await type(draft);
      if (draft === 'a+#ca') expect(search.options.value).toHaveLength(1);
      press('Enter');
      await submit.mock.results.at(-1)!.value;
      expect(router.currentRoute.value.query).toEqual({ q: draft });
      expect(search.open.value).toBe(false);
    }
    scope.stop();
  });

  it('consumes only the selected term, replacing the chip by keyboard or click, and keeps hot tags', async () => {
    vi.useFakeTimers();
    const list = vi.spyOn(api, 'listTags').mockResolvedValue({ tags: [{ tag: 'camp', count: 2 }] });
    const { scope, filters, type, press, submit, search, router } = await home('/?tag=old&author=alice&sort=popular');
    filters.tags.value = [{ tag: 'snow', count: 8 }];
    await type('"C++" + #ca');
    expect(list).toHaveBeenCalledWith(12, 'ca');
    press('ArrowDown');
    press('Enter');
    await submit.mock.results[0].value;
    expect(router.currentRoute.value.query).toEqual({ q: '"C++"', tag: 'camp', author: 'alice', sort: 'popular' });
    expect(filters.displayTags.value.map(({ tag }) => tag)).toEqual(['camp', 'snow']);
    list.mockResolvedValue({ tags: filters.tags.value });
    await type('"C++" #"sn"');
    search.commit('snow');
    await submit.mock.results[1].value;
    expect(filters.searchInput.value).toBe('"C++"');
    expect(filters.queryTag.value).toBe('snow');
    expect(filters.displayTags.value).toEqual(filters.tags.value);
    await filters.selectTag('snow');
    expect(router.currentRoute.value.query).toEqual({ q: '"C++"', author: 'alice', sort: 'popular' });
    await filters.selectTag('snow');
    await filters.selectTag(undefined);
    expect(filters.queryTag.value).toBe('');
    await filters.submitSearch('');
    expect(router.currentRoute.value.query).toEqual({ author: 'alice', sort: 'popular' });
    scope.stop();
  });

  it('ignores clear clicks during IME composition and clears once composition ends', async () => {
    const { scope, submit, search, filters, router } = await home('/?q=camp&tag=snow');
    const field = { focus: vi.fn() };
    search.composing.value = true;
    search.clearSearch(field);
    expect(field.focus).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(filters.searchInput.value).toBe('camp');
    expect(router.currentRoute.value.query).toEqual({ q: 'camp', tag: 'snow' });

    search.composing.value = false;
    search.clearSearch(field);
    expect(submit).toHaveBeenCalledExactlyOnceWith('');
    await submit.mock.results[0].value;
    expect(filters.searchInput.value).toBe('');
    expect(router.currentRoute.value.query).toEqual({ tag: 'snow' });
    scope.stop();
  });

  it('does not submit during composition, on Escape or on blur', async () => {
    vi.useFakeTimers();
    vi.spyOn(api, 'listTags').mockResolvedValue({ tags: [{ tag: 'camp', count: 1 }] });
    const { scope, type, press, submit, search, filters } = await home();
    await type('#ca');
    press('Enter', true);
    search.composing.value = true;
    press('Enter');
    search.composing.value = false;
    press('Escape');
    expect(search.open.value).toBe(false);
    await nextTick();
    await type('#cam');
    search.commit();
    expect(search.open.value).toBe(false);
    expect(filters.searchInput.value).toBe('#cam');
    expect(submit).not.toHaveBeenCalled();
    scope.stop();
  });

  it('round-trips legacy links and raw q through history, sorting and the API', async () => {
    const { scope, router, filters } = await home('/?q=old+name&tag=%23Rare+Tag&author=alice&sort=popular');
    expect(filters.searchInput.value).toBe('old name');
    expect(filters.queryTag.value).toBe('rare-tag');
    const draft = '  "#a b"+#tag "C++"  ';
    await filters.submitSearch(draft);
    const query = { q: draft, tag: 'rare-tag', author: 'alice', sort: 'popular' } as const;
    expect(router.resolve(router.currentRoute.value.fullPath).query).toEqual(query);
    const fetch = vi.fn(async (_url: string) => Response.json({ items: [], nextCursor: null }));
    vi.stubGlobal('fetch', fetch);
    await api.listAvatars(query);
    expect(new URL(fetch.mock.calls[0][0], 'https://test.local').searchParams.get('q')).toBe(draft);
    const go = async (delta: number) => {
      await new Promise<void>((resolve) => {
        const stop = router.afterEach(() => { stop(); resolve(); });
        router.go(delta);
      });
      await nextTick();
    };
    await go(-1);
    expect(filters.searchInput.value).toBe('old name');
    await go(1);
    expect(filters.searchInput.value).toBe(draft);
    await filters.selectSort('new');
    expect(router.currentRoute.value.query).toEqual({ q: draft, tag: 'rare-tag', author: 'alice' });
    await filters.clearFilters();
    expect(router.currentRoute.value.fullPath).toBe('/');
    scope.stop();
  });

  it('renders author chip, tags and icon-only clear button in one filter-bar row', async () => {
    vi.spyOn(api, 'listAvatars').mockResolvedValue({ items: [], nextCursor: null });

    const withTagAndAuthor = await home('/?tag=yurucamp&author=alice');
    const html = await renderToString(createSSRApp(HomeView).use(withTagAndAuthor.router));
    const filterBar = html.match(/<section[^>]*class="filter-bar"[^>]*>[\s\S]*?<\/section>/)?.[0] ?? '';
    expect(filterBar).toBeTruthy();
    expect(filterBar).not.toContain('active-bar');
    expect(filterBar).toContain('tag-strip');

    const authorIdx = filterBar.indexOf(t('home.filterByAuthor', { author: 'alice' }));
    const allTagsIdx = filterBar.indexOf(t('home.allTags'));
    const tagIdx = filterBar.indexOf('#yurucamp');
    const clearBtnMatch = filterBar.match(/<button[^>]*class="clear-filters-btn"[^>]*>[\s\S]*?<\/button>/);
    expect(authorIdx).toBeGreaterThan(-1);
    expect(allTagsIdx).toBeGreaterThan(authorIdx);
    expect(tagIdx).toBeGreaterThan(allTagsIdx);
    expect(clearBtnMatch).toBeTruthy();
    const clearBtn = clearBtnMatch![0];
    expect(clearBtn).toContain(`aria-label="${t('home.clearFilters')}"`);
    expect(clearBtn).toContain(`title="${t('home.clearFilters')}"`);
    expect(clearBtn).toContain('<svg');
    expect(clearBtn).toContain('M13.01 3H2');
    expect(clearBtn.replace(/<[^>]+>/g, '').trim()).toBe('');
    withTagAndAuthor.scope.stop();

    const keywordOnly = await home('/?q=abc');
    const keywordHtml = await renderToString(createSSRApp(HomeView).use(keywordOnly.router));
    const keywordBar = keywordHtml.match(/<section[^>]*class="filter-bar"[^>]*>[\s\S]*?<\/section>/)?.[0] ?? '';
    expect(keywordBar).toContain('clear-filters-btn');
    expect(keywordBar).not.toContain('tag-strip');
    keywordOnly.scope.stop();

    const plain = await home('/');
    const plainHtml = await renderToString(createSSRApp(HomeView).use(plain.router));
    expect(plainHtml).not.toContain('filter-bar');
    expect(plainHtml).not.toContain('clear-filters-btn');
    plain.scope.stop();
  });
});
