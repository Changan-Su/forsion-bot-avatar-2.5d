<script setup lang="ts">
import { SegmentedControl, UiBadge, UiButton, UiCard } from '@bot-avatar/ui';
import { computed, ref, watch } from 'vue';
import type {
  AdminUserBanResponse,
  AdminUserSummary,
  AvatarStatus,
  Report,
  ReportStatus,
} from '@shared/types';
import ModalTransition from '@/components/ModalTransition.vue';
import BanUserModal from '@/components/BanUserModal.vue';
import ConfirmModal from '@/components/ConfirmModal.vue';
import { formatDate, t } from '@/i18n';
import { api } from '@/lib/api';
import { avatarStatusTone, reportStatusTone } from '@/lib/status';
import { authLoaded, getLoginUrl, isAdmin, isSignedIn } from '@/stores/auth';

type FilterStatus = ReportStatus | 'all';

const filterOptions = computed<{ value: FilterStatus; label: string }[]>(() => [
  { value: 'open', label: t('admin.filterOpen') },
  { value: 'resolved', label: t('admin.filterResolved') },
  { value: 'dismissed', label: t('admin.filterDismissed') },
  { value: 'all', label: t('admin.filterAll') },
]);

const statusFilter = ref<FilterStatus>('open');
const reports = ref<Report[]>([]);
const nextCursor = ref<string | null>(null);
const loading = ref(true);
const loadingMore = ref(false);
const error = ref('');
const notice = ref('');
const busyKey = ref<string | null>(null);

const banTarget = ref<AdminUserSummary | null>(null);
const unbanTarget = ref<AdminUserSummary | null>(null);
const unbanning = ref(false);
const unbanError = ref('');

let seq = 0;

async function load() {
  if (!isAdmin.value) {
    reports.value = [];
    nextCursor.value = null;
    loading.value = false;
    return;
  }
  const my = ++seq;
  loading.value = true;
  error.value = '';
  notice.value = '';
  try {
    const res = await api.listReports(statusFilter.value, undefined, 50);
    if (my !== seq) return;
    reports.value = res.items;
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
    const res = await api.listReports(statusFilter.value, nextCursor.value, 50);
    if (my !== seq) return;
    reports.value = [...reports.value, ...res.items];
    nextCursor.value = res.nextCursor;
  } catch (err) {
    if (my !== seq) return;
    error.value = (err as Error).message || t('common.unknownError');
  } finally {
    loadingMore.value = false;
  }
}

watch(
  [authLoaded, isAdmin, statusFilter],
  ([loaded]) => {
    if (loaded) void load();
  },
  { immediate: true },
);

async function setAvatarStatus(avatarId: string, action: 'hide' | 'remove' | 'restore') {
  const key = `avatar:${avatarId}:${action}`;
  if (busyKey.value) return;
  busyKey.value = key;
  error.value = '';
  notice.value = '';
  try {
    const res = await api.setAvatarStatus(avatarId, action);
    reports.value = reports.value.map((r) =>
      r.avatar.id === avatarId
        ? { ...r, avatar: { ...r.avatar, status: res.status as AvatarStatus } }
        : r,
    );
    notice.value = t('admin.actionSuccess');
  } catch (err) {
    error.value = (err as Error).message || t('common.unknownError');
  } finally {
    busyKey.value = null;
  }
}

async function actReport(reportId: number, action: 'resolve' | 'dismiss') {
  const key = `report:${reportId}:${action}`;
  if (busyKey.value) return;
  busyKey.value = key;
  error.value = '';
  notice.value = '';
  try {
    const res = await api.updateReport(reportId, action);
    if (statusFilter.value !== 'all' && statusFilter.value !== res.status) {
      reports.value = reports.value.filter((r) => r.id !== reportId);
    } else {
      reports.value = reports.value.map((r) =>
        r.id === reportId ? { ...r, status: res.status } : r,
      );
    }
    notice.value = t('admin.actionSuccess');
  } catch (err) {
    error.value = (err as Error).message || t('common.unknownError');
  } finally {
    busyKey.value = null;
  }
}

function applyUserBanUpdate(res: AdminUserBanResponse) {
  reports.value = reports.value.map((r) => {
    const updatedReporter =
      r.reporter.id === res.id
        ? { ...r.reporter, banned: res.banned, bannedAt: res.bannedAt, banReason: res.banReason }
        : r.reporter;
    const isAuthor = r.avatar.author.id === res.id;
    const updatedAuthor = isAuthor
      ? { ...r.avatar.author, banned: res.banned, bannedAt: res.bannedAt, banReason: res.banReason }
      : r.avatar.author;
    const nextAvatarStatus: AvatarStatus =
      isAuthor && res.banned && res.hiddenAvatarsCount > 0 && r.avatar.status === 'published'
        ? 'hidden'
        : r.avatar.status;
    return {
      ...r,
      reporter: updatedReporter,
      avatar: {
        ...r.avatar,
        status: nextAvatarStatus,
        author: updatedAuthor,
      },
    };
  });
}

function onAuthorBanned(res: AdminUserBanResponse) {
  error.value = '';
  applyUserBanUpdate(res);
  notice.value =
    res.hiddenAvatarsCount > 0
      ? t('admin.banSuccessHidden', { login: res.login, count: res.hiddenAvatarsCount })
      : t('admin.banSuccess', { login: res.login });
}

async function confirmUnban() {
  if (!unbanTarget.value || unbanning.value) return;
  unbanning.value = true;
  unbanError.value = '';
  error.value = '';
  notice.value = '';
  try {
    const res = await api.setUserBan(unbanTarget.value.id, { action: 'unban' });
    applyUserBanUpdate(res);
    notice.value = t('admin.unbanSuccess', { login: res.login });
    unbanTarget.value = null;
  } catch (err) {
    unbanError.value = (err as Error).message || t('common.unknownError');
  } finally {
    unbanning.value = false;
  }
}
</script>

<template>
  <div class="container page">
    <div v-if="!authLoaded" class="loading-box">
      <div class="spinner" aria-hidden="true" />
      <span>{{ t('common.loading') }}</span>
    </div>

    <div v-else-if="!isAdmin" class="empty-state" role="alert" data-testid="admin-forbidden">
      <h1>{{ t('admin.forbiddenTitle') }}</h1>
      <p>{{ isSignedIn ? t('admin.forbiddenDesc') : t('admin.signInRequired') }}</p>
      <div class="forbidden-actions">
        <UiButton v-if="!isSignedIn" :href="getLoginUrl('/admin')" variant="primary" icon="github">
          {{ t('site.signIn') }}
        </UiButton>
        <UiButton to="/" variant="secondary">{{ t('common.backHome') }}</UiButton>
      </div>
    </div>

    <template v-else>
      <header class="page-head">
        <h1>{{ t('admin.title') }}</h1>

        <SegmentedControl
          v-model="statusFilter"
          :options="filterOptions"
          :label="t('admin.filterLabel')"
        />
      </header>

      <Transition name="notice">
        <p v-if="notice" class="alert alert-success" role="status">{{ notice }}</p>
      </Transition>
      <Transition name="notice">
        <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>
      </Transition>

      <div v-if="loading" class="loading-box">
        <div class="spinner" aria-hidden="true" />
        <span>{{ t('common.loading') }}</span>
      </div>

      <div v-else-if="!reports.length" class="empty-state">
        <h2>{{ t('admin.emptyTitle') }}</h2>
      </div>

      <template v-else>
        <div class="report-list">
          <UiCard
            v-for="report in reports"
            :key="report.id"
            tag="article"
            pad="md"
            class="report-card"
            :data-report-id="report.id"
          >
            <div class="report-top">
              <div class="badges">
                <UiBadge :tone="reportStatusTone(report.status)">
                  {{ t(`common.reportStatus.${report.status}`) }}
                </UiBadge>
                <UiBadge>{{ t(`common.reportReason.${report.reason}`) }}</UiBadge>
                <span class="time">{{ formatDate(report.createdAt) }}</span>
              </div>
              <span class="reporter">{{ t('admin.reporter', { login: report.reporter.login }) }}</span>
            </div>

            <p class="detail-text" :class="{ muted: !report.detail }">
              {{ report.detail || t('admin.noDetail') }}
            </p>

            <div class="target-box">
              <div class="target-meta">
                <div class="target-info">
                  <RouterLink
                    v-if="!report.avatar.deleted"
                    :to="`/a/${encodeURIComponent(report.avatar.id)}`"
                    class="target-name"
                  >
                    {{ report.avatar.name }}
                  </RouterLink>
                  <span v-else class="target-name deleted">{{ report.avatar.name }}</span>

                  <UiBadge :tone="avatarStatusTone(report.avatar.status)" data-testid="report-avatar-status">
                    {{ t(`common.status.${report.avatar.status}`) }}
                  </UiBadge>
                  <UiBadge v-if="report.avatar.deleted" tone="danger">
                    {{ t('admin.avatarDeleted') }}
                  </UiBadge>

                  <span class="target-author">
                    {{ t('admin.author', { login: report.avatar.author.login }) }}
                  </span>
                  <UiBadge
                    v-if="report.avatar.author.banned"
                    tone="danger"
                    data-testid="author-banned-badge"
                  >
                    {{ t('admin.authorBanned') }}
                  </UiBadge>
                </div>

                <p
                  v-if="report.avatar.author.banned && report.avatar.author.banReason"
                  class="ban-reason-note"
                >
                  {{ t('admin.authorBanReason', { reason: report.avatar.author.banReason }) }}
                </p>
              </div>

              <UiButton
                v-if="!report.avatar.deleted"
                :to="`/a/${encodeURIComponent(report.avatar.id)}`"
                size="sm"
                variant="secondary"
                icon-right="external-link"
              >
                {{ t('admin.viewAvatar') }}
              </UiButton>
            </div>

            <div class="controls">
              <div class="control-group">
                <template v-if="!report.avatar.deleted">
                  <UiButton
                    v-if="report.avatar.status !== 'hidden'"
                    size="sm"
                    variant="secondary"
                    :disabled="Boolean(busyKey)"
                    data-testid="admin-hide-btn"
                    @click="setAvatarStatus(report.avatar.id, 'hide')"
                  >
                    {{ t('admin.actionHide') }}
                  </UiButton>
                  <UiButton
                    v-if="report.avatar.status !== 'removed'"
                    size="sm"
                    variant="danger"
                    :disabled="Boolean(busyKey)"
                    data-testid="admin-remove-btn"
                    @click="setAvatarStatus(report.avatar.id, 'remove')"
                  >
                    {{ t('admin.actionRemove') }}
                  </UiButton>
                  <UiButton
                    v-if="report.avatar.status !== 'published'"
                    size="sm"
                    variant="secondary"
                    :disabled="Boolean(busyKey)"
                    data-testid="admin-restore-btn"
                    @click="setAvatarStatus(report.avatar.id, 'restore')"
                  >
                    {{ t('admin.actionRestore') }}
                  </UiButton>
                </template>

                <template v-if="report.avatar.author.id > 0">
                  <UiButton
                    v-if="!report.avatar.author.banned"
                    size="sm"
                    variant="danger"
                    icon="ban"
                    :disabled="Boolean(busyKey)"
                    data-testid="admin-ban-btn"
                    @click="banTarget = report.avatar.author"
                  >
                    {{ t('admin.actionBanAuthor') }}
                  </UiButton>
                  <UiButton
                    v-else
                    size="sm"
                    variant="secondary"
                    icon="shield"
                    :disabled="Boolean(busyKey)"
                    data-testid="admin-unban-btn"
                    @click="() => { unbanError = ''; unbanTarget = report.avatar.author; }"
                  >
                    {{ t('admin.actionUnbanAuthor') }}
                  </UiButton>
                </template>
              </div>

              <div class="control-group">
                <UiButton
                  v-if="report.status !== 'resolved'"
                  size="sm"
                  variant="primary"
                  :disabled="Boolean(busyKey)"
                  data-testid="admin-resolve-btn"
                  @click="actReport(report.id, 'resolve')"
                >
                  {{ t('admin.actionResolve') }}
                </UiButton>
                <UiButton
                  v-if="report.status !== 'dismissed'"
                  size="sm"
                  variant="secondary"
                  :disabled="Boolean(busyKey)"
                  data-testid="admin-dismiss-btn"
                  @click="actReport(report.id, 'dismiss')"
                >
                  {{ t('admin.actionDismiss') }}
                </UiButton>
              </div>
            </div>
          </UiCard>
        </div>

        <div v-if="nextCursor" class="pager">
          <UiButton variant="secondary" :disabled="loadingMore" @click="loadMore">
            {{ loadingMore ? t('common.loadingMore') : t('common.loadMore') }}
          </UiButton>
        </div>
      </template>

      <ModalTransition>
        <BanUserModal
          v-if="banTarget"
          :target="banTarget"
          @close="banTarget = null"
          @banned="onAuthorBanned"
        />
      </ModalTransition>

      <ModalTransition>
        <ConfirmModal
          v-if="unbanTarget"
          :title="t('admin.unbanConfirmTitle', { login: unbanTarget.login })"
          :description="t('admin.unbanConfirmDesc')"
          :confirm-label="unbanning ? t('admin.unbanning') : t('admin.unbanConfirm')"
          :busy="unbanning"
          :error="unbanError"
          @close="unbanTarget = null"
          @confirm="confirmUnban"
        />
      </ModalTransition>
    </template>
  </div>
</template>

<style scoped>
.page {
  padding-top: 28px;
  display: grid;
  gap: 20px;
}

.page-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

.page-head h1 {
  font-size: clamp(24px, 3vw, 30px);
  font-weight: 720;
  letter-spacing: -0.02em;
}

.loading-box {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 64px 0;
  color: var(--text-2);
}

.forbidden-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.report-list {
  display: grid;
  gap: 14px;
}

.report-card {
  display: grid;
  gap: 14px;
}

.report-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.time,
.reporter {
  font-size: 13px;
  color: var(--text-3);
}

.detail-text {
  font-size: 14.5px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.muted {
  color: var(--text-3);
  font-style: italic;
}

.target-box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: var(--bg-soft);
}

.target-meta {
  display: grid;
  gap: 6px;
}

.target-info {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.target-name {
  transition: var(--control-transition);
  font-weight: 680;
  font-size: 15px;
}

.target-name:is(:hover, :focus-visible) {
  color: var(--brand-text);
}

.target-name.deleted {
  color: var(--text-3);
  text-decoration: line-through;
}

.target-author {
  font-size: 13px;
  color: var(--text-2);
}

.ban-reason-note {
  font-size: 12.5px;
  color: var(--danger);
}

.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 4px;
}

.control-group {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.pager {
  display: flex;
  justify-content: center;
  padding-top: 8px;
}
</style>
