<script setup lang="ts">
import { Icon, SegmentedControl, UiButton, UiCard } from '@bot-avatar/ui';
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { AvatarSummary, SortOrder } from '@shared/types';
import { useHomeFilters } from '@/lib/home-filters';
import TagSearch from '@/components/TagSearch.vue';
import AvatarCard from '@/components/AvatarCard.vue';
import { t } from '@/i18n';
import { api } from '@/lib/api';

const items = ref<AvatarSummary[]>([]);
const nextCursor = ref<string | null>(null);
const loading = ref(true);
const loadingMore = ref(false);
const error = ref('');

const {
  tags, displayTags, searchInput, queryQ, queryTag, queryAuthor, querySort, hasActiveFilters,
  updateQuery, submitSearch, selectTag, selectSort, clearFilters,
} = useHomeFilters(useRouter());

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

watch([queryQ, queryTag, queryAuthor, querySort], loadAvatars, { immediate: true });

onMounted(() => {
  void loadTags();
});
</script>

<template>
  <div class="container page">
    <section class="hero">
      <h1>{{ t('home.heroTitle') }}</h1>
      <UiButton to="/publish" variant="primary" icon="plus" class="hero-cta">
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
      <div v-if="displayTags.length" class="tag-strip">
        <button
          v-if="queryTag"
          type="button"
          class="tag-chip"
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
          :aria-pressed="queryTag === item.tag"
          @click="selectTag(item.tag)"
        >
          <span>#{{ item.tag }}</span>
          <span v-if="item.count > 0" class="tag-count">{{ item.count }}</span>
          <Icon v-if="queryTag === item.tag" name="x" :size="12" />
        </button>
      </div>

      <div v-if="hasActiveFilters" class="active-bar">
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
        <UiButton variant="ghost" size="sm" @click="clearFilters">
          {{ t('home.clearFilters') }}
        </UiButton>
      </div>
    </section>

    <section v-if="loading" class="grid" aria-busy="true">
      <UiCard v-for="n in 8" :key="n" pad="none" class="skeleton-card">
        <div class="skeleton-thumb" />
        <div class="skeleton-meta">
          <div class="skeleton-line w-70" />
          <div class="skeleton-line w-45" />
        </div>
      </UiCard>
    </section>

    <section v-else-if="error && !items.length" class="empty-state" role="alert">
      <h2>{{ t('home.errorTitle') }}</h2>
      <p>{{ error }}</p>
      <UiButton variant="primary" @click="loadAvatars">{{ t('common.retry') }}</UiButton>
    </section>

    <section v-else-if="!items.length" class="empty-state">
      <h2>{{ t('home.emptyTitle') }}</h2>
      <p v-if="hasActiveFilters">{{ t('home.emptyDesc') }}</p>
      <div class="empty-actions">
        <UiButton v-if="hasActiveFilters" variant="secondary" @click="clearFilters">
          {{ t('home.clearFilters') }}
        </UiButton>
        <UiButton to="/publish" variant="secondary" icon="plus">
          {{ t('home.publishCta') }}
        </UiButton>
      </div>
    </section>

    <template v-else>
      <section class="grid">
        <AvatarCard v-for="avatar in items" :key="avatar.id" :avatar="avatar" />
      </section>

      <p v-if="error" class="alert alert-error load-more-err" role="alert">{{ error }}</p>

      <div v-if="nextCursor" class="pager">
        <UiButton variant="secondary" :disabled="loadingMore" @click="loadMore">
          {{ loadingMore ? t('common.loadingMore') : t('common.loadMore') }}
        </UiButton>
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
  display: grid;
  gap: 10px;
}

.tag-strip {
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

.active-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.chip-x {
  display: inline-grid;
  place-items: center;
  border: none;
  background: transparent;
  color: inherit;
  padding: 2px;
  cursor: pointer;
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
