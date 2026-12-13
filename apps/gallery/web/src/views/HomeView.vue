<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { AvatarSummary, SortOrder } from '@shared/types';
import AvatarCard from '@/components/AvatarCard.vue';
import { t } from '@/i18n';
import { api } from '@/lib/api';

const route = useRoute();
const router = useRouter();

const items = ref<AvatarSummary[]>([]);
const nextCursor = ref<string | null>(null);
const loading = ref(true);
const loadingMore = ref(false);
const error = ref('');

const tags = ref<{ tag: string; count: number }[]>([]);
const searchInput = ref('');

const queryQ = computed(() => (typeof route.query.q === 'string' ? route.query.q.trim() : ''));
const queryTag = computed(() => (typeof route.query.tag === 'string' ? route.query.tag.trim() : ''));
const queryAuthor = computed(() => (typeof route.query.author === 'string' ? route.query.author.trim() : ''));
const querySort = computed<SortOrder>(() => (route.query.sort === 'popular' ? 'popular' : 'new'));

const hasActiveFilters = computed(
  () => Boolean(queryQ.value || queryTag.value || queryAuthor.value || querySort.value !== 'new'),
);

const displayTags = computed(() => {
  const list = [...tags.value];
  if (queryTag.value && !list.some((item) => item.tag === queryTag.value)) {
    list.unshift({ tag: queryTag.value, count: 0 });
  }
  return list;
});

let loadSeq = 0;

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
    if (v && v.trim()) next[k] = v.trim();
  }
  if (next.sort === 'new') delete next.sort;
  router.push({ path: '/', query: next });
}

function submitSearch() {
  updateQuery({ q: searchInput.value.trim() || undefined });
}

function selectTag(tag: string | undefined) {
  updateQuery({ tag: queryTag.value === tag ? undefined : tag });
}

function selectSort(sort: SortOrder) {
  updateQuery({ sort: sort === 'new' ? undefined : sort });
}

function clearFilters() {
  searchInput.value = '';
  router.push({ path: '/' });
}

async function loadAvatars() {
  const seq = ++loadSeq;
  loading.value = true;
  error.value = '';
  try {
    const res = await api.listAvatars({
      q: queryQ.value || undefined,
      tag: queryTag.value || undefined,
      author: queryAuthor.value || undefined,
      sort: querySort.value,
      limit: 24,
    });
    if (seq !== loadSeq) return;
    items.value = res.items;
    nextCursor.value = res.nextCursor;
  } catch (err) {
    if (seq !== loadSeq) return;
    error.value = (err as Error).message || t('common.unknownError');
    items.value = [];
    nextCursor.value = null;
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

async function loadMore() {
  if (!nextCursor.value || loadingMore.value) return;
  const seq = loadSeq;
  loadingMore.value = true;
  try {
    const res = await api.listAvatars({
      q: queryQ.value || undefined,
      tag: queryTag.value || undefined,
      author: queryAuthor.value || undefined,
      sort: querySort.value,
      cursor: nextCursor.value,
      limit: 24,
    });
    if (seq !== loadSeq) return;
    items.value = [...items.value, ...res.items];
    nextCursor.value = res.nextCursor;
  } catch (err) {
    if (seq !== loadSeq) return;
    error.value = (err as Error).message || t('common.unknownError');
  } finally {
    loadingMore.value = false;
  }
}

async function loadTags() {
  try {
    const res = await api.listTags(24);
    tags.value = res.tags;
  } catch {
    // Tags are optional helper filters; ignore errors quietly
  }
}

watch(
  () => route.query,
  () => {
    searchInput.value = queryQ.value;
    void loadAvatars();
  },
  { immediate: true },
);

onMounted(() => {
  void loadTags();
});
</script>

<template>
  <div class="container page">
    <section class="hero">
      <div class="hero-copy">
        <h1>{{ t('home.heroTitle') }}</h1>
        <p>{{ t('home.heroSubtitle') }}</p>
      </div>
      <RouterLink to="/publish" class="btn btn-primary hero-cta">
        + {{ t('home.publishCta') }}
      </RouterLink>
    </section>

    <section class="controls">
      <form class="search-form" @submit.prevent="submitSearch">
        <input
          v-model="searchInput"
          type="search"
          class="input search-input"
          :placeholder="t('home.searchPlaceholder')"
          :aria-label="t('home.searchPlaceholder')"
        />
        <button type="submit" class="btn">{{ t('home.searchButton') }}</button>
      </form>

      <div class="sort-group" role="group" aria-label="Sort">
        <button
          type="button"
          class="sort-btn"
          :class="{ active: querySort === 'new' }"
          @click="selectSort('new')"
        >
          {{ t('home.sortNew') }}
        </button>
        <button
          type="button"
          class="sort-btn"
          :class="{ active: querySort === 'popular' }"
          @click="selectSort('popular')"
        >
          {{ t('home.sortPopular') }}
        </button>
      </div>
    </section>

    <section v-if="displayTags.length || queryAuthor || hasActiveFilters" class="filter-bar">
      <div v-if="displayTags.length" class="tag-strip">
        <button
          type="button"
          class="tag-chip"
          :class="{ active: !queryTag }"
          @click="selectTag(undefined)"
        >
          {{ t('home.allTags') }}
        </button>
        <button
          v-for="item in displayTags"
          :key="item.tag"
          type="button"
          class="tag-chip"
          :class="{ active: queryTag === item.tag }"
          @click="selectTag(item.tag)"
        >
          <span>#{{ item.tag }}</span>
          <span v-if="item.count > 0" class="tag-count">{{ item.count }}</span>
        </button>
      </div>

      <div v-if="queryAuthor || hasActiveFilters" class="active-bar">
        <span v-if="queryAuthor" class="tag-chip active">
          {{ t('home.filterByAuthor', { author: queryAuthor }) }}
          <button
            type="button"
            class="chip-x"
            aria-label="Clear author filter"
            @click="updateQuery({ author: undefined })"
          >
            ✕
          </button>
        </span>
        <button v-if="hasActiveFilters" type="button" class="btn btn-ghost btn-sm" @click="clearFilters">
          {{ t('home.clearFilters') }}
        </button>
      </div>
    </section>

    <section v-if="loading" class="grid" aria-busy="true">
      <div v-for="n in 8" :key="n" class="card skeleton-card">
        <div class="skeleton-thumb" />
        <div class="skeleton-meta">
          <div class="skeleton-line w-70" />
          <div class="skeleton-line w-45" />
        </div>
      </div>
    </section>

    <section v-else-if="error && !items.length" class="empty-state" role="alert">
      <h2>{{ t('home.errorTitle') }}</h2>
      <p>{{ error }}</p>
      <button type="button" class="btn btn-primary" @click="loadAvatars">{{ t('common.retry') }}</button>
    </section>

    <section v-else-if="!items.length" class="empty-state">
      <h2>{{ t('home.emptyTitle') }}</h2>
      <p>{{ hasActiveFilters ? t('home.emptyDesc') : t('home.emptyDefaultDesc') }}</p>
      <div class="empty-actions">
        <button v-if="hasActiveFilters" type="button" class="btn" @click="clearFilters">
          {{ t('home.clearFilters') }}
        </button>
        <RouterLink to="/publish" class="btn btn-primary">{{ t('home.publishCta') }}</RouterLink>
      </div>
    </section>

    <template v-else>
      <section class="grid">
        <AvatarCard v-for="avatar in items" :key="avatar.id" :avatar="avatar" />
      </section>

      <p v-if="error" class="alert alert-error load-more-err" role="alert">{{ error }}</p>

      <div v-if="nextCursor" class="pager">
        <button type="button" class="btn" :disabled="loadingMore" @click="loadMore">
          {{ loadingMore ? t('common.loadingMore') : t('common.loadMore') }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.page {
  padding-top: 32px;
  display: grid;
  gap: 22px;
}

.hero {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 6px;
}

.hero-copy {
  display: grid;
  gap: 8px;
  max-width: 680px;
}

.hero h1 {
  font-size: clamp(24px, 3.6vw, 34px);
  font-weight: 800;
  letter-spacing: -0.025em;
  line-height: 1.15;
}

.hero p {
  color: var(--text-2);
  font-size: 15px;
}

.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.search-form {
  display: flex;
  gap: 8px;
  flex: 1 1 320px;
  max-width: 480px;
}

.search-input {
  min-width: 0;
}

.sort-group {
  display: inline-flex;
  padding: 3px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--surface-2);
}

.sort-btn {
  border: none;
  background: transparent;
  padding: 6px 14px;
  border-radius: 6px;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text-2);
  transition: background 140ms var(--ease), color 140ms var(--ease);
}

.sort-btn.active {
  background: var(--surface);
  color: var(--text);
  font-weight: 600;
  box-shadow: var(--shadow-sm);
}

.filter-bar {
  display: grid;
  gap: 10px;
}

.tag-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.tag-count {
  font-size: 11px;
  opacity: 0.72;
}

.active-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.chip-x {
  border: none;
  background: transparent;
  padding: 0 2px;
  font-size: 11px;
  line-height: 1;
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 18px;
}

.empty-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  justify-content: center;
}

.pager {
  display: flex;
  justify-content: center;
  padding-top: 8px;
}

.load-more-err {
  margin-top: 8px;
}

.skeleton-card {
  overflow: hidden;
}

.skeleton-thumb {
  aspect-ratio: 1;
  background: var(--surface-2);
  animation: pulse 1.4s ease-in-out infinite;
}

.skeleton-meta {
  padding: 14px;
  display: grid;
  gap: 9px;
}

.skeleton-line {
  height: 13px;
  border-radius: 6px;
  background: var(--surface-2);
  animation: pulse 1.4s ease-in-out infinite;
}

.w-70 {
  width: 70%;
}

.w-45 {
  width: 45%;
}

@keyframes pulse {
  0%,
  100% {
    opacity: 0.55;
  }
  50% {
    opacity: 1;
  }
}

@media (max-width: 640px) {
  .page {
    padding-top: 22px;
  }
  .grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
}
</style>
