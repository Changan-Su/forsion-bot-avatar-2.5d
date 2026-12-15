<script setup lang="ts">
import { Icon, UiBadge, UiButton, UiCard } from '@bot-avatar/ui';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  DESCRIPTION_MAX,
  NAME_MAX,
  checkDescription,
  checkName,
  type CheckedPack,
} from '@shared/validate';
import AvatarPreview from '@/components/AvatarPreview.vue';
import PackDropzone from '@/components/PackDropzone.vue';
import AvatarTags from '@/components/AvatarTags.vue';
import { checkDraft, tagDraft } from '@/lib/avatar-tags';
import { formatBytes, t } from '@/i18n';
import { api } from '@/lib/api';
import {
  clearPendingPack,
  loadPendingPack,
  startMakerBridge,
} from '@/lib/maker-bridge';
import { authLoaded, banReason, getLoginUrl, isBanned, isSignedIn } from '@/stores/auth';

const route = useRoute();
const router = useRouter();

const checkedPack = ref<CheckedPack | null>(null);
const packSourceLabel = ref('');
const makerStatus = ref<'idle' | 'waiting' | 'received' | 'restored'>('idle');
const makerError = ref('');

const name = ref('');
const description = ref('');
const draft = ref(tagDraft());
const checkedTags = computed(() => checkDraft(draft.value));
const agreeDisclaimer = ref(false);

const submitting = ref(false);
const submitError = ref('');

let stopBridge: (() => void) | null = null;

function applyPack(next: CheckedPack, sourceLabel: string) {
  checkedPack.value = next;
  packSourceLabel.value = sourceLabel;
  makerError.value = '';
  submitError.value = '';
  if (!name.value.trim() && next.pack.name) {
    name.value = next.pack.name.trim().slice(0, NAME_MAX);
  }
}

onMounted(() => {
  const fromMaker = route.query.from === 'maker';

  // Restore a pack staged in sessionStorage (e.g., before GitHub OAuth redirect)
  const pending = loadPendingPack();
  if (pending) {
    applyPack(pending, 'Maker');
    makerStatus.value = 'restored';
  }

  // Always start postMessage handshake if opened from Maker, even before sign-in
  const bridge = startMakerBridge({
    fromMaker,
    onPack: (pack) => {
      applyPack(pack, 'Maker');
      makerStatus.value = 'received';
    },
    onInvalidPack: (msg) => {
      makerStatus.value = 'idle';
      makerError.value = t('publish.packInvalid', { message: msg });
    },
  });
  stopBridge = bridge.stop;
  if (bridge.waiting && !pending) {
    makerStatus.value = 'waiting';
  }
});

onBeforeUnmount(() => {
  stopBridge?.();
});

function onFileLoaded(pack: CheckedPack, filename: string) {
  clearPendingPack();
  makerStatus.value = 'idle';
  // Update name to the new pack's name if available
  if (pack.pack.name) {
    name.value = pack.pack.name.trim().slice(0, NAME_MAX);
  }
  applyPack(pack, filename);
}

const canSubmit = computed(
  () =>
    Boolean(
      !isBanned.value &&
        checkedPack.value &&
        name.value.trim() &&
        checkedTags.value.ok &&
        agreeDisclaimer.value &&
        !submitting.value,
    ),
);

async function submit() {
  submitError.value = '';
  if (isBanned.value) {
    submitError.value = t('common.accountBannedDesc');
    return;
  }
  if (!checkedPack.value) {
    submitError.value = t('publish.needPack');
    return;
  }
  if (!agreeDisclaimer.value) {
    submitError.value = t('publish.needDisclaimer');
    return;
  }
  const nameCheck = checkName(name.value);
  if (!nameCheck.ok) {
    submitError.value = nameCheck.message;
    return;
  }
  const descCheck = checkDescription(description.value);
  if (!descCheck.ok) {
    submitError.value = descCheck.message;
    return;
  }
  const tagsCheck = checkedTags.value;
  if (!tagsCheck.ok) {
    submitError.value = tagsCheck.message;
    return;
  }

  submitting.value = true;
  try {
    const created = await api.createAvatar({
      name: nameCheck.value,
      description: descCheck.value,
      ...tagsCheck.value,
      pack: checkedPack.value.pack,
      agreeDisclaimer: true,
    });
    clearPendingPack();
    router.push(`/a/${encodeURIComponent(created.id)}`);
  } catch (err) {
    submitError.value = (err as Error).message || t('common.unknownError');
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="container page">
    <header class="page-head">
      <h1>{{ t('publish.title') }}</h1>
      <p>{{ t('publish.subtitle') }}</p>
    </header>

    <div v-if="!authLoaded" class="loading-box">
      <div class="spinner" aria-hidden="true" />
      <span>{{ t('common.loading') }}</span>
    </div>

    <div v-else-if="!isSignedIn" class="empty-state">
      <h2>{{ t('publish.signInTitle') }}</h2>
      <Transition name="notice">
        <p v-if="makerStatus === 'waiting'" class="alert" role="status">
          {{ t('publish.waitingMaker') }}
        </p>
        <p v-else-if="checkedPack" class="alert alert-success" role="status">
          {{ t('publish.signInWithPending', { name: checkedPack.pack.name || 'avatar' }) }}
        </p>
      </Transition>
      <Transition name="notice">
        <p v-if="makerError" class="alert alert-error" role="alert">{{ makerError }}</p>
      </Transition>
      <UiButton :href="getLoginUrl('/publish')" variant="primary" icon="github">
        {{ t('site.signIn') }}
      </UiButton>
    </div>

    <div v-else-if="isBanned" class="empty-state banned-state" role="alert" data-testid="publish-banned">
      <div class="banned-icon-wrap" aria-hidden="true">
        <Icon name="ban" :size="24" />
      </div>
      <h2>{{ t('common.accountBannedTitle') }}</h2>
      <p>{{ t('common.accountBannedDesc') }}</p>
      <Transition name="notice">
        <p v-if="banReason" class="alert alert-error">
          {{ t('common.accountBannedReason', { reason: banReason }) }}
        </p>
      </Transition>
      <UiButton to="/" variant="secondary">{{ t('common.backHome') }}</UiButton>
    </div>

    <div v-else class="layout">
      <div class="preview-col">
        <AvatarPreview
          :pack="checkedPack?.pack ?? null"
          :show-actions="Boolean(checkedPack)"
          :hint="checkedPack ? t('publish.previewMoveHint') : ''"
        >
          <template #empty>
            <p>{{ t('publish.previewEmpty') }}</p>
          </template>
        </AvatarPreview>

        <UiCard v-if="checkedPack" pad="sm" class="pack-summary">
          <span class="pack-label">{{ packSourceLabel }}</span>
          <UiBadge>{{ formatBytes(checkedPack.size) }}</UiBadge>
        </UiCard>
      </div>

      <UiCard tag="form" pad="md" class="form" @submit.prevent="submit">
        <Transition name="notice">
          <p v-if="makerStatus === 'waiting'" class="alert" role="status">
            {{ t('publish.waitingMaker') }}
          </p>
          <p v-else-if="makerStatus === 'received'" class="alert alert-success" role="status">
            {{ t('publish.makerReceived') }}
          </p>
          <p v-else-if="makerStatus === 'restored'" class="alert alert-success" role="status">
            {{ t('publish.makerRestored') }}
          </p>
        </Transition>
        <Transition name="notice">
          <p v-if="makerError" class="alert alert-error" role="alert">{{ makerError }}</p>
        </Transition>

        <PackDropzone :has-pack="Boolean(checkedPack)" @loaded="onFileLoaded" />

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
            :placeholder="t('publish.namePlaceholder')"
            data-testid="publish-name"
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
            :placeholder="t('publish.descPlaceholder')"
            data-testid="publish-desc"
          />
        </label>

        <AvatarTags v-model="draft" />

        <div class="disclaimer-box">
          <div class="disclaimer-title">{{ t('publish.disclaimerTitle') }}</div>
          <label class="checkbox-row">
            <span class="checkbox-mark">
              <input
                v-model="agreeDisclaimer"
                type="checkbox"
                data-testid="publish-disclaimer"
              />
              <Icon name="check" :size="12" />
            </span>
            <span>
              {{ t('publish.disclaimerText') }}
              <span class="disclaimer-links">
                <RouterLink to="/terms" target="_blank" rel="noopener noreferrer" class="inline-link">
                  <span>{{ t('publish.disclaimerTermsLink') }}</span>
                  <Icon name="external-link" :size="12" />
                </RouterLink>
                <span class="link-sep" aria-hidden="true">·</span>
                <RouterLink to="/privacy" target="_blank" rel="noopener noreferrer" class="inline-link">
                  <span>{{ t('publish.disclaimerPrivacyLink') }}</span>
                  <Icon name="external-link" :size="12" />
                </RouterLink>
              </span>
            </span>
          </label>
        </div>

        <Transition name="notice">
          <p v-if="submitError" class="alert alert-error" role="alert">{{ submitError }}</p>
        </Transition>

        <div class="submit-row">
          <UiButton to="/" variant="secondary">{{ t('common.cancel') }}</UiButton>
          <UiButton
            type="submit"
            variant="primary"
            :disabled="!canSubmit"
            data-testid="publish-submit"
          >
            {{ submitting ? t('publish.submitting') : t('publish.submit') }}
          </UiButton>
        </div>
      </UiCard>
    </div>
  </div>
</template>

<style scoped>
.page {
  padding-top: 28px;
  display: grid;
  gap: 22px;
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

.banned-state {
  border-color: color-mix(in srgb, var(--danger) 35%, transparent);
}

.banned-icon-wrap {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--danger-bg);
  color: var(--danger);
}

.layout {
  display: grid;
  grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
  gap: 24px;
  align-items: start;
}

.preview-col {
  display: grid;
  gap: 12px;
  position: sticky;
  top: calc(var(--header-h) + 20px);
}

.pack-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 13.5px;
}

.pack-label {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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

.counter {
  font-size: 12px;
  font-weight: 400;
  color: var(--text-3);
}

.disclaimer-box {
  padding: 14px 16px;
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: var(--bg-soft);
  display: grid;
  gap: 10px;
}

.disclaimer-title {
  font-size: 13.5px;
  font-weight: 650;
}

.checkbox-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--text-2);
  cursor: pointer;
}

.disclaimer-links {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-left: 4px;
}

.inline-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--brand-text);
  font-weight: 600;
}

.link-sep {
  color: var(--text-3);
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
