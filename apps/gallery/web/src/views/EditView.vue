<script setup lang="ts">
import { Icon, UiBadge, UiButton, UiCard } from '@bot-avatar/ui';
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { AvatarDetail, UpdateAvatarRequest } from '@shared/types';
import {
  DESCRIPTION_MAX,
  NAME_MAX,
  checkDescription,
  checkName,
  checkTags,
  type CheckedPack,
} from '@shared/validate';
import AvatarPreview from '@/components/AvatarPreview.vue';
import PackDropzone from '@/components/PackDropzone.vue';
import TagInput from '@/components/TagInput.vue';
import { formatBytes, t } from '@/i18n';
import { ApiClientError, api } from '@/lib/api';
import { avatarStatusTone } from '@/lib/status';
import { authLoaded, banReason, getLoginUrl, isBanned, isSignedIn, user } from '@/stores/auth';

const route = useRoute();
const router = useRouter();
const avatarId = computed(() => String(route.params.id ?? ''));

const detail = ref<AvatarDetail | null>(null);
const loading = ref(true);
const loadError = ref('');

const name = ref('');
const description = ref('');
const tags = ref<string[]>([]);
const replacementPack = ref<CheckedPack | null>(null);

const saving = ref(false);
const saveError = ref('');

let seq = 0;

async function load() {
  const my = ++seq;
  loading.value = true;
  loadError.value = '';
  saveError.value = '';
  replacementPack.value = null;
  try {
    const data = await api.getAvatar(avatarId.value);
    if (my !== seq) return;
    detail.value = data;
    name.value = data.name;
    description.value = data.description;
    tags.value = [...data.tags];
  } catch (err) {
    if (my !== seq) return;
    detail.value = null;
    if (err instanceof ApiClientError && (err.status === 404 || err.status === 410)) {
      loadError.value = t('edit.notFound');
    } else {
      loadError.value = (err as Error).message || t('common.unknownError');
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

function onPackLoaded(pack: CheckedPack) {
  replacementPack.value = pack;
  saveError.value = '';
}

function sameTags(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

async function submit() {
  if (!detail.value || saving.value) return;
  saveError.value = '';

  const nameCheck = checkName(name.value);
  if (!nameCheck.ok) {
    saveError.value = nameCheck.message;
    return;
  }
  const descCheck = checkDescription(description.value);
  if (!descCheck.ok) {
    saveError.value = descCheck.message;
    return;
  }
  const tagsCheck = checkTags(tags.value);
  if (!tagsCheck.ok) {
    saveError.value = tagsCheck.message;
    return;
  }

  const patch: UpdateAvatarRequest = {};
  if (nameCheck.value !== detail.value.name) patch.name = nameCheck.value;
  if (descCheck.value !== detail.value.description) patch.description = descCheck.value;
  if (!sameTags(tagsCheck.value, detail.value.tags)) patch.tags = tagsCheck.value;
  if (replacementPack.value) patch.pack = replacementPack.value.pack;

  if (Object.keys(patch).length === 0) {
    saveError.value = t('edit.noChanges');
    return;
  }

  saving.value = true;
  try {
    await api.updateAvatar(detail.value.id, patch);
    router.push(`/a/${encodeURIComponent(detail.value.id)}`);
  } catch (err) {
    saveError.value = (err as Error).message || t('common.unknownError');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="container page">
    <div class="crumb">
      <RouterLink :to="`/a/${encodeURIComponent(avatarId)}`" class="back-link">
        <Icon name="arrow-left" :size="15" />
        <span>{{ t('edit.backToDetail') }}</span>
      </RouterLink>
    </div>

    <header class="page-head">
      <h1>{{ t('edit.title') }}</h1>
      <p>{{ t('edit.subtitle') }}</p>
    </header>

    <div v-if="!authLoaded || loading" class="loading-box">
      <div class="spinner" aria-hidden="true" />
      <span>{{ t('edit.loading') }}</span>
    </div>

    <div v-else-if="!isSignedIn" class="empty-state">
      <h2>{{ t('publish.signInTitle') }}</h2>
      <p>{{ t('edit.forbidden') }}</p>
      <UiButton :href="getLoginUrl(route.fullPath)" variant="primary" icon="github">
        {{ t('site.signIn') }}
      </UiButton>
    </div>

    <div v-else-if="isBanned" class="empty-state" role="alert" data-testid="edit-banned">
      <h2>{{ t('edit.bannedBlocked') }}</h2>
      <p v-if="banReason">{{ t('common.accountBannedReason', { reason: banReason }) }}</p>
      <UiButton to="/me" variant="secondary">{{ t('site.navMe') }}</UiButton>
    </div>

    <div v-else-if="loadError || !detail" class="empty-state" role="alert">
      <h2>{{ t('edit.notFound') }}</h2>
      <p v-if="loadError">{{ loadError }}</p>
      <UiButton to="/" variant="primary">{{ t('common.backHome') }}</UiButton>
    </div>

    <div v-else-if="!detail.isMine" class="empty-state" role="alert">
      <h2>{{ t('edit.forbidden') }}</h2>
      <UiButton :to="`/a/${encodeURIComponent(detail.id)}`" variant="primary">
        {{ t('edit.backToDetail') }}
      </UiButton>
    </div>

    <div v-else-if="detail.status !== 'published'" class="empty-state" role="alert" data-testid="edit-status-blocked">
      <UiBadge :tone="avatarStatusTone(detail.status)">
        {{ t(`common.status.${detail.status}`) }}
      </UiBadge>
      <h2>{{ detail.status === 'removed' ? t('edit.removedBlocked') : t('edit.hiddenBlocked') }}</h2>
      <UiButton to="/me" variant="primary">{{ t('site.navMe') }}</UiButton>
    </div>

    <div v-else class="layout">
      <div class="preview-col">
        <AvatarPreview
          :pack="replacementPack?.pack ?? null"
          :pack-url="replacementPack ? null : detail.packUrl"
          :hint="t('publish.previewMoveHint')"
        />
      </div>

      <UiCard tag="form" pad="md" class="form" @submit.prevent="submit">
        <label class="field">
          <span class="field-label">
            <span>{{ t('publish.nameLabel') }} *</span>
            <span class="counter">{{ [...name].length }} / {{ NAME_MAX }}</span>
          </span>
          <input
            v-model="name"
            type="text"
            class="input"
            required
            :maxlength="NAME_MAX"
            data-testid="edit-name"
          />
        </label>

        <label class="field">
          <span class="field-label">
            <span>{{ t('publish.descLabel') }}</span>
            <span class="counter">{{ [...description].length }} / {{ DESCRIPTION_MAX }}</span>
          </span>
          <textarea
            v-model="description"
            class="textarea"
            :maxlength="DESCRIPTION_MAX"
            data-testid="edit-desc"
          />
        </label>

        <div class="field">
          <span class="field-label">{{ t('publish.tagsLabel') }}</span>
          <TagInput v-model="tags" />
        </div>

        <div class="field">
          <span class="field-label">{{ t('edit.replacePackLabel') }}</span>
          <p class="hint">{{ t('edit.replacePackHint') }}</p>
          <div v-if="replacementPack" class="alert alert-success replaced-row">
            <span>{{ t('edit.packReplaced', { size: formatBytes(replacementPack.size) }) }}</span>
            <UiButton size="sm" variant="secondary" @click="replacementPack = null">
              {{ t('edit.clearNewPack') }}
            </UiButton>
          </div>
          <PackDropzone compact :has-pack="Boolean(replacementPack)" @loaded="onPackLoaded" />
        </div>

        <p v-if="saveError" class="alert alert-error" role="alert">{{ saveError }}</p>

        <div class="submit-row">
          <UiButton :to="`/a/${encodeURIComponent(detail.id)}`" variant="secondary">
            {{ t('common.cancel') }}
          </UiButton>
          <UiButton type="submit" variant="primary" :disabled="saving" data-testid="edit-submit">
            {{ saving ? t('edit.submitting') : t('edit.submit') }}
          </UiButton>
        </div>
      </UiCard>
    </div>
  </div>
</template>

<style scoped>
.page {
  padding-top: 24px;
  display: grid;
  gap: 20px;
}

.back-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 550;
  color: var(--text-2);
  transition: color 0.15s;
}

.back-link:hover {
  color: var(--brand-text);
}

.page-head {
  display: grid;
  gap: 6px;
}

.page-head h1 {
  font-size: clamp(24px, 3vw, 30px);
  font-weight: 720;
  letter-spacing: -0.02em;
}

.page-head p {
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

.layout {
  display: grid;
  grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
  gap: 24px;
  align-items: start;
}

.preview-col {
  position: sticky;
  top: calc(var(--header-h) + 20px);
}

.form {
  display: grid;
  gap: 18px;
}

.field {
  display: grid;
  gap: 7px;
}

.field-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13.5px;
  font-weight: 600;
}

.counter,
.hint {
  font-size: 12.5px;
  font-weight: 400;
  color: var(--text-3);
}

.replaced-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.submit-row {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

@media (max-width: 880px) {
  .layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .preview-col {
    position: static;
  }
}
</style>
