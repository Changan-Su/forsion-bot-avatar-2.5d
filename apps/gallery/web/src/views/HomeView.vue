<script setup lang="ts">
import { Icon, SegmentedControl, UiButton, UiCard } from '@bot-avatar/ui';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { AvatarListResponse, AvatarSummary, SortOrder } from '@shared/types';
import { useHomeFilters } from '@/lib/home-filters';
import TagSearch from '@/components/TagSearch.vue';
import AvatarCard from '@/components/AvatarCard.vue';
import { t } from '@/i18n';
import { api } from '@/lib/api';

const LOADING_DELAY_MS = 200;
const SKELETON_MIN_MS = 400;

const items = ref<AvatarSummary[]>([]);
const nextCursor = ref<string | null>(null);
const loading = ref(true);
const showSkeleton = ref(false);
const loadingMore = ref(false);
const showLoadingMore = ref(false);
const error = ref('');
const canObserve = typeof IntersectionObserver === 'function';
const sentinel = ref<HTMLElement | null>(null);

const {
  tags, displayTags, searchInput, queryQ, queryTag, queryAuthor, querySort, hasActiveFilters,
  updateQuery, submitSearch, selectTag, selectSort, clearFilters,
} = useHomeFilters(useRouter());

// Hide the hero publish CTA when the unfiltered catalog is empty so the empty
// state does not show two identical publish buttons.
const showHeroCta = computed(
  () => loading.value || !!error.value || items.value.length > 0 || hasActiveFilters.value,
);

const sortOptions = computed<{ value: SortOrder; label: string }[]>(() => [
  { value: 'new', label: t('home.sortNew') },
  { value: 'popular', label: t('home.sortPopular') },
]);

const sortModel = computed<SortOrder>({
  get: () => querySort.value,
  set: (next) => {
    if (next !== querySort.value) selectSort(next);
  },
});

let loadSeq = 0;
let skeletonTimer: ReturnType<typeof setTimeout> | undefined;
let skeletonUntil = 0;

onBeforeUnmount(() => {
  ++loadSeq;
  clearTimeout(skeletonTimer);
});

async function loadAvatars() {
  const seq = ++loadSeq;
  clearTimeout(skeletonTimer);
  loading.value = true;
  loadingMore.value = false;
  nextCursor.value = null;
  error.value = '';
  // Keep a visible skeleton and its original deadline across rapid filter changes.
  if (!items.value.length && !showSkeleton.value) {
    skeletonTimer = setTimeout(() => {
      if (seq !== loadSeq) return;
      showSkeleton.value = true;
      skeletonUntil = performance.now() + SKELETON_MIN_MS;
    }, LOADING_DELAY_MS);
  }

  let result: AvatarListResponse | undefined;
  let message = '';
  try {
    result = await api.listAvatars({
      q: queryQ.value || undefined,
      tag: queryTag.value || undefined,
      author: queryAuthor.value || undefined,
      sort: querySort.value,
      limit: 24,
    });
  } catch (err) {
    message = (err as Error).message || t('common.unknownError');
  }
  if (seq !== loadSeq) return;
  clearTimeout(skeletonTimer);
  const finish = () => {
    if (seq !== loadSeq) return;
    items.value = result?.items ?? [];
    nextCursor.value = result?.nextCursor ?? null;
    error.value = message;
    showSkeleton.value = false;
    loading.value = false;
  };
  const remaining = showSkeleton.value ? skeletonUntil - performance.now() : 0;
  if (remaining > 0) skeletonTimer = setTimeout(finish, remaining);
  else finish();
}

// The sentinel must disconnect immediately, even if the indicator never appears.
watch(loadingMore, (pending, _, onCleanup) => {
  showLoadingMore.value = false;
  if (!pending) return;
  const timer = setTimeout(() => { showLoadingMore.value = true; }, LOADING_DELAY_MS);
  onCleanup(() => clearTimeout(timer));
});

async function loadMore() {
  const cursor = nextCursor.value;
  if (!cursor || loading.value || loadingMore.value) return;
  const seq = loadSeq;
  loadingMore.value = true;
  error.value = '';
  try {
    const res = await api.listAvatars({
      q: queryQ.value || undefined,
      tag: queryTag.value || undefined,
      author: queryAuthor.value || undefined,
      sort: querySort.value,
      cursor,
      limit: 24,
    });
    if (seq !== loadSeq) return;
    items.value = [...items.value, ...res.items];
    // Stop if the server returns a page that cannot advance the list.
    nextCursor.value = res.items.length && res.nextCursor !== cursor ? res.nextCursor : null;
  } catch (err) {
    if (seq !== loadSeq) return;
    error.value = (err as Error).message || t('common.unknownError');
  } finally {
    if (seq === loadSeq) loadingMore.value = false;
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

watch([queryQ, queryTag, queryAuthor, querySort], loadAvatars, { immediate: true });

// Each successful append mounts a fresh sentinel. Observing it again also covers
// tall viewports where the end of the list never leaves the preload area.
watch(sentinel, (target, _, onCleanup) => {
  if (!target) return;
  const observer = new IntersectionObserver((entries) => {
    if (sentinel.value !== target || error.value) return;
    if (entries.some((entry) => entry.isIntersecting)) void loadMore();
  }, { rootMargin: '0px 0px 400px 0px' });
  observer.observe(target);
  onCleanup(() => observer.disconnect());
}, { flush: 'post' });

onMounted(() => {
  void loadTags();
});
</script>

<template>
  <div class="container page">
    <section class="hero">
      <h1>{{ t('home.heroTitle') }}</h1>
      <UiButton v-if="showHeroCta" to="/publish" variant="primary" icon="plus" class="hero-cta">
        {{ t('home.publishCta') }}
      </UiButton>
    </section>

    <section class="controls">
      <TagSearch
        v-model="searchInput"
        class="avatar-search"
        avatar-search
        :label="t('home.searchPlaceholder')"
        @search="submitSearch"
      />

      <SegmentedControl
        v-model="sortModel"
        :options="sortOptions"
        :label="t('home.sortLabel')"
      />
    </section>

    <section v-if="displayTags.length || hasActiveFilters" class="filter-bar">
      <div v-if="displayTags.length || queryAuthor" class="tag-strip">
        <Transition name="notice">
          <span v-if="queryAuthor" class="tag-chip active">
            <span>{{ t('home.filterByAuthor', { author: queryAuthor }) }}</span>
            <button
              type="button"
              class="chip-x"
              :aria-label="t('home.clearAuthor')"
              @click="updateQuery({ author: undefined })"
            >
              <Icon name="x" :size="12" />
            </button>
          </span>
        </Transition>
        <Transition name="notice">
          <button
            v-if="queryTag"
            type="button"
            class="tag-chip"
            @click="selectTag(undefined)"
          >
            {{ t('home.allTags') }}
          </button>
        </Transition>
        <button
          v-for="item in displayTags"
          :key="item.tag"
          type="button"
          class="tag-chip"
          :class="{ active: queryTag === item.tag }"
          :aria-pressed="queryTag === item.tag"
          @click="selectTag(item.tag)"
        >
          <span>#{{ item.tag }}</span>
          <span v-if="item.count > 0" class="tag-count">{{ item.count }}</span>
          <Transition name="notice">
            <Icon v-if="queryTag === item.tag" name="x" :size="12" />
          </Transition>
        </button>
      </div>

      <Transition name="notice">
        <button
          v-if="hasActiveFilters"
          type="button"
          class="clear-filters-btn"
          :aria-label="t('home.clearFilters')"
          :title="t('home.clearFilters')"
          @click="clearFilters"
        >
          <Icon name="filter-x" :size="16" />
        </button>
      </Transition>
    </section>

    <div v-if="showSkeleton || items.length" class="results">
      <Transition name="results">
        <section v-if="showSkeleton" class="grid" aria-busy="true">
          <UiCard v-for="n in 8" :key="n" pad="none" class="skeleton-card">
            <div class="skeleton-thumb" />
            <div class="skeleton-meta">
              <div class="skeleton-line w-70" />
              <div class="skeleton-line w-45" />
            </div>
          </UiCard>
        </section>
        <section v-else class="grid" :aria-busy="loading" :inert="loading">
          <AvatarCard v-for="avatar in items" :key="avatar.id" :avatar="avatar" />
        </section>
      </Transition>
    </div>

    <section v-else-if="!loading && error" class="empty-state" role="alert">
      <h2>{{ t('home.errorTitle') }}</h2>
      <p>{{ error }}</p>
      <UiButton variant="primary" @click="loadAvatars">{{ t('common.retry') }}</UiButton>
    </section>

    <section v-else-if="!loading" class="empty-state">
      <h2>{{ t('home.emptyTitle') }}</h2>
      <p v-if="hasActiveFilters">{{ t('home.emptyDesc') }}</p>
      <div class="empty-actions">
        <UiButton v-if="hasActiveFilters" variant="secondary" @click="clearFilters">
          {{ t('home.clearFilters') }}
        </UiButton>
        <UiButton v-else to="/publish" variant="secondary" icon="plus">
          {{ t('home.publishCta') }}
        </UiButton>
      </div>
    </section>

    <template v-if="items.length">
      <Transition name="notice">
        <p v-if="error" class="alert alert-error load-more-err" role="alert">{{ error }}</p>
      </Transition>

      <div v-if="nextCursor" class="pager">
        <template v-if="loadingMore">
          <div v-if="showLoadingMore" class="loading-more" role="status">
            <span class="spinner" aria-hidden="true" />
            {{ t('common.loadingMore') }}
          </div>
        </template>
        <UiButton v-else-if="error || !canObserve" variant="secondary" @click="loadMore">
          {{ error ? t('common.retry') : t('common.loadMore') }}
        </UiButton>
        <div v-else ref="sentinel" class="sentinel" aria-hidden="true" />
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
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 6px;
}

.hero h1 {
  max-width: 680px;
  font-size: clamp(24px, 3.6vw, 34px);
  font-weight: 720;
  letter-spacing: -0.025em;
  line-height: 1.2;
}

.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.controls .avatar-search {
  flex: 1 1 320px;
  max-width: 480px;
}

.filter-bar {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.tag-strip {
  flex: 1 1 0;
  min-width: 0;
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.tag-chip {
  max-width: 100%;
  height: auto;
  min-height: 28px;
  overflow-wrap: anywhere;
}

.tag-count {
  font-size: 11px;
  opacity: 0.72;
}

.clear-filters-btn {
  flex: none;
  margin-left: auto;
  width: 28px;
  height: 28px;
  padding: 0;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  transition: var(--control-transition);
}

.clear-filters-btn:is(:hover, :focus-visible) {
  background: var(--surface-2);
  color: var(--text);
}

.chip-x {
  display: inline-grid;
  place-items: center;
  border: none;
  background: transparent;
  color: inherit;
  padding: 2px;
  cursor: pointer;
  border-radius: 50%;
  transition: var(--control-transition);
}

.results {
  display: grid;
}

.grid {
  grid-area: 1 / 1;
  align-self: start;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 18px;
  transition: opacity 150ms;
}

.grid[inert] {
  opacity: 0.6;
  pointer-events: none;
}

.results-enter-from,
.results-leave-to {
  opacity: 0;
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

.sentinel {
  width: 100%;
  height: 1px;
}

.loading-more {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--text-2);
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

@media (prefers-reduced-motion: reduce) {
  .grid {
    transition: none;
  }
  .skeleton-thumb,
  .skeleton-line,
  .loading-more .spinner {
    animation: none;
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
