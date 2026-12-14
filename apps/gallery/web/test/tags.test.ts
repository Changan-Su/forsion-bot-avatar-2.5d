import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSSRApp, effectScope, h, nextTick, ref } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createMemoryHistory, createRouter } from 'vue-router';
import AvatarTags from '@/components/AvatarTags.vue';
import HomeView from '@/views/HomeView.vue';
import { api } from '@/lib/api';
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
    expect(html).toContain('role="combobox"');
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

  it('only applies an existing selection in search-only mode, never partial text on blur', () => {
    const scope = effectScope();
    const commit = vi.fn();
    const search = scope.run(() => useTagSuggestions(ref('#cam'), { searchOnly: true }, commit))!;
    search.commit();
    expect(commit).not.toHaveBeenCalled();
    search.commit('camp');
    expect(commit).toHaveBeenCalledExactlyOnceWith('camp');
    scope.stop();
  });
});
