<script setup lang="ts">
import { Icon, UiBadge, UiButton, UiCard } from '@bot-avatar/ui';
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { AvatarDetail } from '@shared/types';
import ModalTransition from '@/components/ModalTransition.vue';
import AvatarPreview from '@/components/AvatarPreview.vue';
import ConfirmModal from '@/components/ConfirmModal.vue';
import ReportModal from '@/components/ReportModal.vue';
import { buildPlaygroundImportUrl } from '@/config';
import { formatBytes, formatDate, t } from '@/i18n';
import { ApiClientError, api } from '@/lib/api';
import { avatarStatusTone } from '@/lib/status';
import { banReason, getLoginUrl, isAdmin, isBanned, isSignedIn, user } from '@/stores/auth';

const route = useRoute();
const router = useRouter();

const avatarId = computed(() => String(route.params.id ?? ''));
const detail = ref<AvatarDetail | null>(null);
const loading = ref(true);
const notFound = ref(false);
const error = ref('');

const likeBusy = ref(false);
const authPrompt = ref('');
const reportOpen = ref(false);
const reportSuccess = ref(false);
const deleteOpen = ref(false);
const deleting = ref(false);
const deleteError = ref('');

const importHref = computed(() =>
  detail.value ? buildPlaygroundImportUrl(detail.value.id) : '',
);

const downloadFilename = computed(() => {
  const raw = detail.value?.name || detail.value?.id || 'avatar';
  const safe = raw.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'avatar';
  return `${safe}.json`;
});

const canEditMine = computed(
  () => Boolean(detail.value?.isMine && detail.value.status === 'published' && !isBanned.value),
);

const canDeleteMine = computed(
  () =>
    Boolean(
      detail.value?.isMine &&
        !isBanned.value &&
        (detail.value.status === 'published' || isAdmin.value),
    ),
);

let seq = 0;

async function load() {
  const my = ++seq;
  loading.value = true;
  notFound.value = false;
  error.value = '';
  authPrompt.value = '';
  reportSuccess.value = false;
  try {
    const data = await api.getAvatar(avatarId.value);
    if (my !== seq) return;
    detail.value = data;
  } catch (err) {
    if (my !== seq) return;
    detail.value = null;
    if (err instanceof ApiClientError && (err.status === 404 || err.status === 410)) {
      notFound.value = true;
    } else {
      error.value = (err as Error).message || t('common.unknownError');
    }
  } finally {
    if (my === seq) loading.value = false;
  }
}

watch(
  [avatarId, () => user.value?.login ?? null],
  () => {
    void load();
  },
  { immediate: true },
);

async function toggleLike() {
  if (!detail.value || likeBusy.value) return;
  if (!isSignedIn.value) {
    authPrompt.value = t('detail.likeSignInHint');
    return;
  }
  if (isBanned.value) {
    error.value = t('detail.bannedActionHint');
    return;
  }
  authPrompt.value = '';
  likeBusy.value = true;
  try {
    const res = detail.value.likedByMe
      ? await api.unlikeAvatar(detail.value.id)
      : await api.likeAvatar(detail.value.id);
    detail.value = {
      ...detail.value,
      likedByMe: res.liked,
      likeCount: res.likeCount,
    };
  } catch (err) {
    if (err instanceof ApiClientError && err.status === 401) {
      authPrompt.value = t('detail.likeSignInHint');
    } else {
      error.value = (err as Error).message || t('common.unknownError');
    }
  } finally {
    likeBusy.value = false;
  }
}

function openReport() {
  if (!isSignedIn.value) {
    authPrompt.value = t('detail.reportSignInRequired');
    return;
  }
  if (isBanned.value) {
    error.value = t('detail.bannedActionHint');
    return;
  }
  authPrompt.value = '';
  reportOpen.value = true;
}

let deletedId: string | undefined;

function afterDeleteLeave() {
  if (deletedId === avatarId.value) void router.push('/me');
  deletedId = undefined;
}

async function confirmDelete() {
  if (!detail.value || deleting.value) return;
  deleting.value = true;
  deleteError.value = '';
  try {
    const id = detail.value.id;
    await api.deleteAvatar(id);
    if (id !== avatarId.value) return;
    deletedId = id;
    deleteOpen.value = false;
  } catch (err) {
    deleteError.value = (err as Error).message || t('common.unknownError');
  } finally {
    deleting.value = false;
  }
}
</script>

<template>
  <div class="container page">
    <div class="crumb">
      <RouterLink to="/" class="back-link">
        <Icon name="arrow-left" :size="15" />
        <span>{{ t('detail.backToList') }}</span>
      </RouterLink>
    </div>

    <Transition name="notice">
      <div v-if="isBanned" class="alert alert-error ban-banner" role="alert" data-testid="banned-banner">
        <Icon name="ban" :size="18" class="ban-icon" />
        <div class="ban-copy">
          <strong>{{ t('common.accountBannedTitle') }}</strong>
          <p>{{ t('common.accountBannedDesc') }}</p>
          <p v-if="banReason">{{ t('common.accountBannedReason', { reason: banReason }) }}</p>
        </div>
      </div>
    </Transition>

    <div v-if="loading" class="loading-box">
      <div class="spinner" aria-hidden="true" />
      <span>{{ t('common.loading') }}</span>
    </div>

    <div v-else-if="notFound" class="empty-state">
      <h1>{{ t('detail.notFoundTitle') }}</h1>
      <p>{{ t('detail.notFoundDesc') }}</p>
      <UiButton to="/" variant="primary">{{ t('common.backHome') }}</UiButton>
    </div>

    <div v-else-if="error && !detail" class="empty-state" role="alert">
      <h2>{{ t('common.unknownError') }}</h2>
      <p>{{ error }}</p>
      <UiButton variant="primary" @click="load">{{ t('common.retry') }}</UiButton>
    </div>

    <template v-else-if="detail">
      <Transition name="notice">
        <div v-if="detail.status === 'hidden'" class="alert alert-warn" role="status" data-testid="status-banner-hidden">
          {{ t('detail.statusBannerHidden') }}
        </div>
        <div v-else-if="detail.status === 'removed'" class="alert alert-error" role="status" data-testid="status-banner-removed">
          {{ t('detail.statusBannerRemoved') }}
        </div>
      </Transition>

      <div class="layout">
        <AvatarPreview :pack-url="detail.packUrl" :hint="t('detail.moveHint')" />

        <UiCard pad="md" class="info">
          <div class="title-row">
            <h1>{{ detail.name }}</h1>
            <UiBadge v-if="detail.status !== 'published'" :tone="avatarStatusTone(detail.status)">
              {{ t(`common.status.${detail.status}`) }}
            </UiBadge>
          </div>

          <div class="author-row">
            <RouterLink :to="{ path: '/', query: { author: detail.author.login } }" class="author-link">
              <img
                v-if="detail.author.avatarUrl"
                :src="detail.author.avatarUrl"
                :alt="detail.author.login"
                class="author-img"
                width="24"
                height="24"
              />
              <span v-else class="author-img placeholder" aria-hidden="true">
                {{ detail.author.login.slice(0, 1).toUpperCase() }}
              </span>
              <span>@{{ detail.author.login }}</span>
            </RouterLink>
          </div>

          <p class="description" :class="{ muted: !detail.description }">
            {{ detail.description || t('detail.noDescription') }}
          </p>

          <div class="tags">
            <template v-if="detail.tags.length">
              <RouterLink
                v-for="tag in detail.tags"
                :key="tag"
                :to="{ path: '/', query: { tag } }"
                class="tag-chip"
              >
                #{{ tag }}
              </RouterLink>
            </template>
            <span v-else class="muted-small">{{ t('detail.noTags') }}</span>
          </div>

          <dl class="facts">
            <div>
              <dt>{{ t('detail.sizeLabel') }}</dt>
              <dd>{{ formatBytes(detail.packSize) }}</dd>
            </div>
            <div>
              <dt>{{ t('detail.publishedLabel') }}</dt>
              <dd>{{ formatDate(detail.createdAt) }}</dd>
            </div>
            <div>
              <dt>{{ t('detail.updatedLabel') }}</dt>
              <dd>{{ formatDate(detail.updatedAt) }}</dd>
            </div>
          </dl>

          <div class="primary-actions">
            <UiButton
              v-if="detail.status === 'published'"
              :href="importHref"
              target="_blank"
              rel="noopener noreferrer"
              variant="primary"
              icon-right="external-link"
              data-testid="import-playground-btn"
            >
              {{ t('detail.importPlayground') }}
            </UiButton>
            <UiButton
              :href="detail.packUrl"
              :download="downloadFilename"
              variant="secondary"
              icon="download"
              data-testid="download-json-btn"
            >
              {{ t('detail.downloadJson') }}
            </UiButton>
          </div>

          <div class="secondary-actions">
            <UiButton
              v-if="detail.status === 'published'"
              variant="secondary"
              icon="heart"
              :icon-filled="detail.likedByMe"
              :class="['like-btn', { liked: detail.likedByMe }]"
              :disabled="likeBusy || isBanned"
              data-testid="like-btn"
              @click="toggleLike"
            >
              <span>{{ detail.likedByMe ? t('detail.liked') : t('detail.like') }}</span>
              <span class="count" data-testid="like-count">{{ detail.likeCount }}</span>
            </UiButton>

            <UiButton
              v-if="detail.status === 'published'"
              variant="secondary"
              icon="flag"
              :disabled="isBanned"
              data-testid="report-btn"
              @click="openReport"
            >
              {{ reportSuccess ? t('detail.reported') : t('detail.report') }}
            </UiButton>

            <template v-if="detail.isMine">
              <UiButton
                v-if="canEditMine"
                :to="`/a/${encodeURIComponent(detail.id)}/edit`"
                variant="secondary"
                icon="edit"
                data-testid="edit-avatar-btn"
              >
                {{ t('detail.editAvatar') }}
              </UiButton>
              <UiButton
                v-if="canDeleteMine"
                variant="danger"
                icon="trash"
                data-testid="delete-avatar-btn"
                @click="deleteOpen = true"
              >
                {{ t('detail.deleteAvatar') }}
              </UiButton>
            </template>
          </div>

          <Transition name="notice">
            <div v-if="authPrompt" class="alert auth-prompt" role="status">
              <span>{{ authPrompt }}</span>
              <UiButton :href="getLoginUrl(route.fullPath)" variant="primary" size="sm" icon="github">
                {{ t('site.signIn') }}
              </UiButton>
            </div>
          </Transition>

          <Transition name="notice">
            <p v-if="reportSuccess" class="alert alert-success" role="status">
              {{ t('detail.reportSuccess') }}
            </p>
          </Transition>

          <Transition name="notice">
            <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>
          </Transition>
        </UiCard>
      </div>

      <ModalTransition>
        <ReportModal
          v-if="reportOpen"
          :avatar-id="detail.id"
          @close="reportOpen = false"
          @submitted="reportSuccess = true"
        />
      </ModalTransition>

      <ModalTransition @after-leave="afterDeleteLeave">
        <ConfirmModal
          v-if="deleteOpen"
          :title="t('detail.deleteConfirmTitle')"
          :description="t('detail.deleteConfirmDesc', { name: detail.name })"
          :confirm-label="deleting ? t('detail.deleting') : t('detail.deleteAvatar')"
          danger
          :busy="deleting"
          :error="deleteError"
          @close="deleteOpen = false"
          @confirm="confirmDelete"
        />
      </ModalTransition>
    </template>
  </div>
</template>

<style scoped>
.page {
  padding-top: 24px;
  display: grid;
  gap: 18px;
}

.crumb {
  display: flex;
  align-items: center;
}

.back-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 550;
  color: var(--text-2);
  transition: var(--control-transition);
}

.back-link:is(:hover, :focus-visible) {
  color: var(--brand-text);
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

.layout {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}

.info {
  display: grid;
  gap: 18px;
}

.title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.title-row h1 {
  font-size: clamp(22px, 3vw, 28px);
  font-weight: 720;
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}

.author-row {
  display: flex;
  align-items: center;
}

.author-link {
  transition: var(--control-transition);
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-2);
}

.author-link:is(:hover, :focus-visible) {
  color: var(--brand-text);
}

.author-img {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  object-fit: cover;
}

.author-img.placeholder {
  display: grid;
  place-items: center;
  background: var(--brand-soft);
  color: var(--brand-text);
  font-size: 12px;
  font-weight: 700;
}

.description {
  font-size: 14.5px;
  line-height: 1.65;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--text);
}

.muted {
  color: var(--text-3);
  font-style: italic;
}

.muted-small {
  font-size: 13px;
  color: var(--text-3);
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.facts {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin: 0;
  padding: 12px 14px;
  border-radius: var(--radius);
  background: var(--bg-soft);
  border: 1px solid var(--border);
}

.facts dt {
  font-size: 12px;
  color: var(--text-3);
}

.facts dd {
  margin: 3px 0 0;
  font-size: 13.5px;
  font-weight: 600;
}

.primary-actions,
.secondary-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.like-btn :deep(.icon) {
  transition: transform var(--dur-base) var(--ease-out);
}
.like-btn.liked :deep(.icon) { transform: scale(1.1); }

.like-btn.liked {
  border-color: color-mix(in srgb, var(--danger) 45%, var(--border));
  background: var(--danger-bg);
  color: var(--danger);
}

.like-btn.liked:hover:not(:disabled) {
  background: color-mix(in srgb, var(--danger) 16%, transparent);
}

.like-btn .count {
  padding-left: 2px;
  font-weight: 700;
}

.auth-prompt {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

@media (max-width: 860px) {
  .layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .facts {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
