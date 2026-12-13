<script setup lang="ts">
import { ref, watch } from 'vue';
import type { AvatarStatus, Report, ReportStatus } from '@shared/types';
import { formatDate, t } from '@/i18n';
import { api } from '@/lib/api';
import { authLoaded, getLoginUrl, isAdmin, isSignedIn } from '@/stores/auth';

type FilterStatus = ReportStatus | 'all';

const FILTERS: { value: FilterStatus; key: string }[] = [
  { value: 'open', key: 'admin.filterOpen' },
  { value: 'resolved', key: 'admin.filterResolved' },
  { value: 'dismissed', key: 'admin.filterDismissed' },
  { value: 'all', key: 'admin.filterAll' },
];

const statusFilter = ref<FilterStatus>('open');
const reports = ref<Report[]>([]);
const nextCursor = ref<string | null>(null);
const loading = ref(true);
const loadingMore = ref(false);
const error = ref('');
const notice = ref('');
const busyKey = ref<string | null>(null);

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
        <a v-if="!isSignedIn" :href="getLoginUrl('/admin')" class="btn btn-primary">
          {{ t('site.signIn') }}
        </a>
        <RouterLink to="/" class="btn">{{ t('common.backHome') }}</RouterLink>
      </div>
    </div>

    <template v-else>
      <header class="page-head">
        <div>
          <h1>{{ t('admin.title') }}</h1>
          <p>{{ t('admin.subtitle') }}</p>
        </div>

        <div class="filter-tabs" role="tablist">
          <button
            v-for="f in FILTERS"
            :key="f.value"
            type="button"
            role="tab"
            class="tab-btn"
            :class="{ active: statusFilter === f.value }"
            :aria-selected="statusFilter === f.value"
            @click="statusFilter = f.value"
          >
            {{ t(f.key) }}
          </button>
        </div>
      </header>

      <p v-if="notice" class="alert alert-success" role="status">{{ notice }}</p>
      <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>

      <div v-if="loading" class="loading-box">
        <div class="spinner" aria-hidden="true" />
        <span>{{ t('common.loading') }}</span>
      </div>

      <div v-else-if="!reports.length" class="empty-state">
        <h2>{{ t('admin.emptyTitle') }}</h2>
        <p>{{ t('admin.emptyDesc') }}</p>
      </div>

      <template v-else>
        <div class="report-list">
          <article
            v-for="report in reports"
            :key="report.id"
            class="report-card card"
            :data-report-id="report.id"
          >
            <div class="report-top">
              <div class="badges">
                <span class="badge" :class="`badge-${report.status}`">
                  {{ t(`common.reportStatus.${report.status}`) }}
                </span>
                <span class="badge">{{ t(`common.reportReason.${report.reason}`) }}</span>
                <span class="time">{{ formatDate(report.createdAt) }}</span>
              </div>
              <span class="reporter">{{ t('admin.reporter', { login: report.reporter.login }) }}</span>
            </div>

            <p class="detail-text" :class="{ muted: !report.detail }">
              {{ report.detail || t('admin.noDetail') }}
            </p>

            <div class="target-box">
              <div class="target-info">
                <RouterLink :to="`/a/${encodeURIComponent(report.avatar.id)}`" class="target-name">
                  {{ report.avatar.name }}
                </RouterLink>
                <span class="badge" :class="`badge-${report.avatar.status}`" data-testid="report-avatar-status">
                  {{ t(`common.status.${report.avatar.status}`) }}
                </span>
                <span class="target-author">
                  {{ t('admin.author', { login: report.avatar.author.login }) }}
                </span>
              </div>
              <RouterLink :to="`/a/${encodeURIComponent(report.avatar.id)}`" class="btn btn-sm">
                {{ t('admin.viewAvatar') }} ↗
              </RouterLink>
            </div>

            <div class="controls">
              <div class="control-group">
                <button
                  v-if="report.avatar.status !== 'hidden'"
                  type="button"
                  class="btn btn-sm"
                  :disabled="Boolean(busyKey)"
                  data-testid="admin-hide-btn"
                  @click="setAvatarStatus(report.avatar.id, 'hide')"
                >
                  {{ t('admin.actionHide') }}
                </button>
                <button
                  v-if="report.avatar.status !== 'removed'"
                  type="button"
                  class="btn btn-sm btn-danger"
                  :disabled="Boolean(busyKey)"
                  data-testid="admin-remove-btn"
                  @click="setAvatarStatus(report.avatar.id, 'remove')"
                >
                  {{ t('admin.actionRemove') }}
                </button>
                <button
                  v-if="report.avatar.status !== 'published'"
                  type="button"
                  class="btn btn-sm"
                  :disabled="Boolean(busyKey)"
                  data-testid="admin-restore-btn"
                  @click="setAvatarStatus(report.avatar.id, 'restore')"
                >
                  {{ t('admin.actionRestore') }}
                </button>
              </div>

              <div class="control-group">
                <button
                  v-if="report.status !== 'resolved'"
                  type="button"
                  class="btn btn-sm btn-primary"
                  :disabled="Boolean(busyKey)"
                  data-testid="admin-resolve-btn"
                  @click="actReport(report.id, 'resolve')"
                >
                  {{ t('admin.actionResolve') }}
                </button>
                <button
                  v-if="report.status !== 'dismissed'"
                  type="button"
                  class="btn btn-sm"
                  :disabled="Boolean(busyKey)"
                  data-testid="admin-dismiss-btn"
                  @click="actReport(report.id, 'dismiss')"
                >
                  {{ t('admin.actionDismiss') }}
                </button>
              </div>
            </div>
          </article>
        </div>

        <div v-if="nextCursor" class="pager">
          <button type="button" class="btn" :disabled="loadingMore" @click="loadMore">
            {{ loadingMore ? t('common.loadingMore') : t('common.loadMore') }}
          </button>
        </div>
      </template>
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

.filter-tabs {
  display: inline-flex;
  padding: 3px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--surface-2);
}

.tab-btn {
  border: none;
  background: transparent;
  padding: 6px 13px;
  border-radius: 6px;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text-2);
}

.tab-btn.active {
  background: var(--surface);
  color: var(--text);
  font-weight: 600;
  box-shadow: var(--shadow-sm);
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
  padding: 18px 20px;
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

.target-info {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.target-name {
  font-weight: 700;
  font-size: 15px;
}

.target-name:hover {
  color: var(--brand-text);
}

.target-author {
  font-size: 13px;
  color: var(--text-2);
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
