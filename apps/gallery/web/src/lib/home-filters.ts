import { computed, ref, watch } from 'vue';
import type { Router } from 'vue-router';
import type { SortOrder } from '@shared/types';
import { normalizeTag } from '@shared/validate';

export function useHomeFilters(router: Router) {
  const query = computed(() => router.currentRoute.value.query);
  const queryQ = computed(() => (typeof query.value.q === 'string' ? query.value.q : ''));
  const searchInput = ref(queryQ.value);
  const queryTag = computed(() => (typeof query.value.tag === 'string' ? normalizeTag(query.value.tag) : ''));
  const queryAuthor = computed(() => (typeof query.value.author === 'string' ? query.value.author.trim() : ''));
  const querySort = computed<SortOrder>(() => (query.value.sort === 'popular' ? 'popular' : 'new'));

  const hasActiveFilters = computed(
    () => Boolean(queryQ.value || queryTag.value || queryAuthor.value || querySort.value !== 'new'),
  );

  const tags = ref<{ tag: string; count: number }[]>([]);
  const displayTags = computed(() => {
    const list = [...tags.value];
    if (queryTag.value && !list.some((item) => item.tag === queryTag.value)) {
      list.unshift({ tag: queryTag.value, count: 0 });
    }
    return list;
  });

  function updateQuery(patch: Record<string, string | undefined>) {
    const next: Record<string, string> = {};
    const merged: Record<string, string | undefined> = {
      q: queryQ.value || undefined,
      tag: queryTag.value || undefined,
      author: queryAuthor.value || undefined,
      sort: querySort.value !== 'new' ? querySort.value : undefined,
      ...patch,
    };
    for (const [k, v] of Object.entries(merged)) {
      if (v) next[k] = v;
    }
    if (next.sort === 'new') delete next.sort;
    return router.push({ path: '/', query: next });
  }

  function submitSearch(q: string, tag?: string) {
    searchInput.value = q;
    return updateQuery({ q, ...(tag ? { tag } : {}) });
  }

  function selectTag(tag: string | undefined) {
    return updateQuery({ tag: queryTag.value === tag ? undefined : tag });
  }

  function selectSort(sort: SortOrder) {
    return updateQuery({ sort: sort === 'new' ? undefined : sort });
  }

  function clearFilters() {
    searchInput.value = '';
    return router.push({ path: '/' });
  }

  watch(query, () => {
    searchInput.value = queryQ.value;
  });

  return {
    tags, displayTags, searchInput, queryQ, queryTag, queryAuthor, querySort, hasActiveFilters,
    updateQuery, submitSearch, selectTag, selectSort, clearFilters,
  };
}
