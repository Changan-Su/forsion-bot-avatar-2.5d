<script setup lang="ts">
import { ref, watch } from 'vue';
import type { AvatarSummary } from '@shared/types';
import ConfirmModal from '@/components/ConfirmModal.vue';
import { formatDate, t } from '@/i18n';
import { api } from '@/lib/api';
import { authLoaded, getLoginUrl, isSignedIn, user } from '@/stores/auth';

const items = ref<AvatarSummary[]>([]);
const nextCursor = ref<string | null>(null);
const loading = ref(true);
const loadingMore = ref(false);
const error = ref('');

const deleteTarget = ref<AvatarSummary | null>(null);
const deleting = ref(false);
const deleteError = ref('');

let seq = 0;

async function load() {
  if (!isSignedIn.value) {
    items.value = [];
    nextCursor.value = null;
    loading.value = false;
    return;
  }
  const my = ++seq;
  loading.value = true;
  error.value = '';
  try {
    const res = await api.listMyAvatars(undefined, 24);
    if (my !== seq) return;
    items.value = res.items;
    nextCursor.value = res.nextCursor;
  } catch (err) {
    if (my !== seq) return;
    error.value = (err as Error).message || t('common.unknownError');
  } finally {
    if (my === seq) loading.value = false;
  }
}

async function loadMore() {
  if (!nextCursor.value || loadingMore.value) return;
  const my = seq;
  loadingMore.value = true;
  try {
    const res = await api.listMyAvatars(nextCursor.value, 24);
    if (my !== seq) return;
    items.value = [...items.value, ...res.items];
    nextCursor.value = res.nextCursor;
  } catch (err) {
    if (my !== seq) return;
    error.value = (err as Error).message || t('common.unknownError');
  } finally {
    loadingMore.value = false;
  }
}

watch(
  [authLoaded, () => user.value?.login ?? null],
  ([loaded]) => {
    if (loaded) void load();
  },
  { immediate: true },
);

async function confirmDelete() {
  if (!deleteTarget.value || deleting.value) return;
  deleting.value = true;
  deleteError.value = '';
  try {
    await api.deleteAvatar(deleteTarget.value.id);
    items.value = items.value.filter((item) => item.id !== deleteTarget.value!.id);
    deleteTarget.value = null;
  } catch (err) {
    deleteError.value = (err as Error).message || t('common.unknownError');
  } finally {
    deleting.value = false;
  }
}
</script>

<template>
  <div class="container page">
    <header class="page-head">
      <div>
        <h1>{{ t('me.title') }}</h1>
        <p>{{ t('me.subtitle') }}</p>
      </div>
      <RouterLink v-if="isSignedIn" to="/publish" class="btn btn-primary">
        + {{ t('me.publishNew') }}
      </RouterLink>
    </header>

    <div v-if="!authLoaded || loading" class="loading-box">
      <div class="spinner" aria-hidden="true" />
      <span>{{ t('common.loading') }}</span>
    </div>

    <div v-else-if="!isSignedIn" class="empty-state">
      <h2>{{ t('me.signInTitle') }}</h2>
      <p>{{ t('me.signInDesc') }}</p>
      <a :href="getLoginUrl('/me')" class="btn btn-primary">{{ t('site.signIn') }}</a>
    </div>

    <div v-else-if="error && !items.length" class="empty-state" role="alert">
      <h2>{{ t('common.unknownError') }}</h2>
      <p>{{ error }}</p>
      <button type="button" class="btn btn-primary" @click="load">{{ t('common.retry') }}</button>
    </div>

    <div v-else-if="!items.length" class="empty-state">
      <h2>{{ t('me.emptyTitle') }}</h2>
      <p>{{ t('me.emptyDesc') }}</p>
      <RouterLink to="/publish" class="btn btn-primary">{{ t('me.publishNew') }}</RouterLink>
    </div>

    <template v-else>
      <div class="list">
        <article
          v-for="item in items"
          :key="item.id"
          class="row-card card"
          :data-avatar-id="item.id"
          :data-avatar-status="item.status"
        >
          <RouterLink :to="`/a/${encodeURIComponent(item.id)}`" class="thumb-link">
            <img :src="item.thumbUrl" :alt="item.name" class="thumb" loading="lazy" />
          </RouterLink>

          <div class="info">
            <div class="title-line">
              <RouterLink :to="`/a/${encodeURIComponent(item.id)}`" class="name">
                {{ item.name }}
              </RouterLink>
              <span class="badge" :class="`badge-${item.status}`" data-testid="avatar-status-badge">
                {{ t(`common.status.${item.status}`) }}
              </span>
            </div>

            <p v-if="item.description" class="desc">{{ item.description }}</p>

            <div class="meta-line">
              <span>♥ {{ item.likeCount }}</span>
              <span>·</span>
              <span>{{ t('common.updatedAt', { date: formatDate(item.updatedAt) }) }}</span>
              <span v-if="item.status === 'hidden'" class="status-note warn">
                · {{ t('me.hiddenNote') }}
              </span>
              <span v-else-if="item.status === 'removed'" class="status-note danger">
                · {{ t('me.removedNote') }}
              </span>
            </div>

            <div v-if="item.tags.length" class="tags">
              <span v-for="tag in item.tags" :key="tag" class="mini-tag">#{{ tag }}</span>
            </div>
          </div>

          <div class="actions">
            <RouterLink :to="`/a/${encodeURIComponent(item.id)}`" class="btn btn-sm">
              {{ t('me.view') }}
            </RouterLink>
            <RouterLink
              v-if="item.status !== 'removed'"
              :to="`/a/${encodeURIComponent(item.id)}/edit`"
              class="btn btn-sm"
            >
              {{ t('me.edit') }}
            </RouterLink>
            <button
              type="button"
              class="btn btn-sm btn-danger"
              @click="() => { deleteError = ''; deleteTarget = item; }"
            >
              {{ t('me.delete') }}
            </button>
          </div>
        </article>
      </div>

      <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>

      <div v-if="nextCursor" class="pager">
        <button type="button" class="btn" :disabled="loadingMore" @click="loadMore">
          {{ loadingMore ? t('common.loadingMore') : t('common.loadMore') }}
        </button>
      </div>
    </template>

    <ConfirmModal
      v-if="deleteTarget"
      :title="t('detail.deleteConfirmTitle')"
      :description="t('detail.deleteConfirmDesc', { name: deleteTarget.name })"
      :confirm-label="deleting ? t('detail.deleting') : t('me.delete')"
      danger
      :busy="deleting"
      :error="deleteError"
      @close="deleteTarget = null"
      @confirm="confirmDelete"
    />
  </div>
</template>

<style scoped>
.page {
  padding-top: 28px;
  display: grid;
  gap: 22px;
}

.page-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 14px;
}

.page-head h1 {
  font-size: clamp(24px, 3vw, 30px);
  font-weight: 800;
}

.page-head p {
  margin-top: 4px;
  color: var(--text-2);
  font-size: 14.5px;
}

.loading-box {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 64px 0;
  color: var(--text-2);
}

.list {
  display: grid;
  gap: 14px;
}

.row-card {
  display: grid;
  grid-template-columns: 88px minmax(0, 1fr) auto;
  gap: 16px;
  align-items: center;
  padding: 14px;
}

.thumb-link {
  width: 88px;
  height: 88px;
  border-radius: var(--radius);
  overflow: hidden;
  border: 1px solid var(--border);
  background: var(--bg-soft);
}

.thumb {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.info {
  display: grid;
  gap: 6px;
  min-width: 0;
}

.title-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.name {
  font-size: 16px;
  font-weight: 700;
  overflow-wrap: anywhere;
}

.name:hover {
  color: var(--brand-text);
}

.desc {
  font-size: 13.5px;
  color: var(--text-2);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.meta-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--text-3);
}

.status-note.warn {
  color: var(--warn-text);
  font-weight: 500;
}

.status-note.danger {
  color: var(--danger);
  font-weight: 500;
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.mini-tag {
  font-size: 11.5px;
  color: var(--text-3);
  background: var(--surface-2);
  padding: 2px 7px;
  border-radius: 999px;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.pager {
  display: flex;
  justify-content: center;
  padding-top: 8px;
}

@media (max-width: 720px) {
  .row-card {
    grid-template-columns: 72px minmax(0, 1fr);
    align-items: start;
  }
  .thumb-link {
    width: 72px;
    height: 72px;
  }
  .actions {
    grid-column: 1 / -1;
    justify-content: flex-end;
  }
}
</style>
