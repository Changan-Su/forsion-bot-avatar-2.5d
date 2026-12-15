<script setup lang="ts">
import { Icon, UiBadge, UiButton, UiCard } from '@bot-avatar/ui';
import { ref, watch } from 'vue';
import type { AvatarSummary } from '@shared/types';
import ModalTransition from '@/components/ModalTransition.vue';
import ConfirmModal from '@/components/ConfirmModal.vue';
import { formatDate, t } from '@/i18n';
import { api } from '@/lib/api';
import { avatarStatusTone } from '@/lib/status';
import { authLoaded, banReason, getLoginUrl, isAdmin, isBanned, isSignedIn, user } from '@/stores/auth';

const items = ref<AvatarSummary[]>([]);
const nextCursor = ref<string | null>(null);
const loading = ref(true);
const loadingMore = ref(false);
const error = ref('');

const deleteTarget = ref<AvatarSummary | null>(null);
const deleting = ref(false);
const deleteError = ref('');

let seq = 0;

function canEdit(item: AvatarSummary): boolean {
  return item.status === 'published' && !isBanned.value;
}

function canDelete(item: AvatarSummary): boolean {
  return !isBanned.value && (item.status === 'published' || isAdmin.value);
}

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
      <UiButton v-if="isSignedIn && !isBanned && items.length" to="/publish" variant="primary" icon="plus">
        {{ t('me.publishNew') }}
      </UiButton>
    </header>

    <Transition name="notice">
      <div v-if="isBanned" class="alert alert-error ban-banner" role="alert" data-testid="me-banned-banner">
        <Icon name="ban" :size="18" class="ban-icon" />
        <div class="ban-copy">
          <strong>{{ t('common.accountBannedTitle') }}</strong>
          <p>{{ t('common.accountBannedDesc') }}</p>
          <p v-if="banReason">{{ t('common.accountBannedReason', { reason: banReason }) }}</p>
        </div>
      </div>
    </Transition>

    <div v-if="!authLoaded || loading" class="loading-box">
      <div class="spinner" aria-hidden="true" />
      <span>{{ t('common.loading') }}</span>
    </div>

    <div v-else-if="!isSignedIn" class="empty-state">
      <h2>{{ t('me.signInTitle') }}</h2>
      <UiButton :href="getLoginUrl('/me')" variant="primary" icon="github">{{ t('site.signIn') }}</UiButton>
    </div>

    <div v-else-if="error && !items.length" class="empty-state" role="alert">
      <h2>{{ t('common.unknownError') }}</h2>
      <p>{{ error }}</p>
      <UiButton variant="primary" @click="load">{{ t('common.retry') }}</UiButton>
    </div>

    <div v-else-if="!items.length" class="empty-state">
      <h2>{{ t('me.emptyTitle') }}</h2>
      <p>{{ t('me.emptyDesc') }}</p>
      <UiButton v-if="!isBanned" to="/publish" variant="primary" icon="plus">
        {{ t('me.publishNew') }}
      </UiButton>
    </div>

    <template v-else>
      <div class="list">
        <UiCard
          v-for="item in items"
          :key="item.id"
          tag="article"
          pad="sm"
          class="row-card"
          :data-avatar-id="item.id"
          :data-avatar-status="item.status"
        >
          <RouterLink :to="`/a/${encodeURIComponent(item.id)}`" class="thumb-link">
            <img :src="item.thumbUrl" :alt="item.name" class="thumb" loading="lazy" decoding="async" />
          </RouterLink>

          <div class="info">
            <div class="title-line">
              <RouterLink :to="`/a/${encodeURIComponent(item.id)}`" class="name">
                {{ item.name }}
              </RouterLink>
              <UiBadge :tone="avatarStatusTone(item.status)" data-testid="avatar-status-badge">
                {{ t(`common.status.${item.status}`) }}
              </UiBadge>
            </div>

            <p v-if="item.description" class="desc">{{ item.description }}</p>

            <div class="meta-line">
              <span class="likes-meta">
                <Icon name="heart" :size="12" filled class="heart" />
                <span>{{ item.likeCount }}</span>
              </span>
              <span>·</span>
              <span>{{ t('common.updatedAt', { date: formatDate(item.updatedAt) }) }}</span>
              <span v-if="item.status === 'hidden'" class="status-note warn" data-testid="me-status-note">
                · {{ t('me.hiddenNote') }}
              </span>
              <span v-else-if="item.status === 'removed'" class="status-note danger" data-testid="me-status-note">
                · {{ t('me.removedNote') }}
              </span>
            </div>

            <div v-if="item.tags.length" class="tags">
              <span v-for="tag in item.tags" :key="tag" class="mini-tag">#{{ tag }}</span>
            </div>
          </div>

          <div class="actions">
            <UiButton :to="`/a/${encodeURIComponent(item.id)}`" size="sm" variant="secondary">
              {{ t('me.view') }}
            </UiButton>
            <UiButton
              v-if="canEdit(item)"
              :to="`/a/${encodeURIComponent(item.id)}/edit`"
              size="sm"
              variant="secondary"
              icon="edit"
              data-testid="me-edit-btn"
            >
              {{ t('me.edit') }}
            </UiButton>
            <UiButton
              v-if="canDelete(item)"
              size="sm"
              variant="danger"
              icon="trash"
              data-testid="me-delete-btn"
              @click="() => { deleteError = ''; deleteTarget = item; }"
            >
              {{ t('me.delete') }}
            </UiButton>
          </div>
        </UiCard>
      </div>

      <Transition name="notice">
        <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>
      </Transition>

      <div v-if="nextCursor" class="pager">
        <UiButton variant="secondary" :disabled="loadingMore" @click="loadMore">
          {{ loadingMore ? t('common.loadingMore') : t('common.loadMore') }}
        </UiButton>
      </div>
    </template>

    <ModalTransition>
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
    </ModalTransition>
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
  font-weight: 720;
  letter-spacing: -0.02em;
}

.page-head p {
  margin-top: 4px;
  color: var(--text-2);
  font-size: 14.5px;
}

.ban-banner {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.ban-icon {
  margin-top: 2px;
  flex: none;
}

.ban-copy {
  display: grid;
  gap: 4px;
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
  transition: var(--control-transition);
  font-size: 16px;
  font-weight: 680;
  overflow-wrap: anywhere;
}

.name:is(:hover, :focus-visible) {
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

.likes-meta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.heart {
  color: var(--danger);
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
