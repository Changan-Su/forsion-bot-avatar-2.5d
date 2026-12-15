<script setup lang="ts">
import { Icon, UiButton } from '@bot-avatar/ui';
import { ref } from 'vue';
import type { AdminUserBanResponse, AdminUserSummary } from '@shared/types';
import { BAN_REASON_MAX } from '@shared/validate';
import { t } from '@/i18n';
import { api } from '@/lib/api';

const props = defineProps<{
  target: AdminUserSummary;
}>();

const emit = defineEmits<{
  close: [];
  banned: [res: AdminUserBanResponse];
}>();

const reason = ref('');
const hideAvatars = ref(true);
const submitting = ref(false);
const error = ref('');

async function submit() {
  if (submitting.value) return;
  submitting.value = true;
  error.value = '';
  try {
    const res = await api.setUserBan(props.target.id, {
      action: 'ban',
      reason: reason.value.trim() || undefined,
      hideAvatars: hideAvatars.value,
    });
    emit('banned', res);
    emit('close');
  } catch (err) {
    error.value = (err as Error).message || t('common.unknownError');
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div
    class="modal-backdrop" role="dialog" aria-modal="true"
    @click.self="!submitting && emit('close')"
    @keydown.esc.stop="!$event.isComposing && !submitting && emit('close')"
  >
    <div class="modal-panel">
      <div class="head">
        <h2>{{ t('admin.banModalTitle', { login: target.login }) }}</h2>
        <UiButton
          variant="ghost"
          size="sm"
          icon="x"
          class="close-btn"
          :aria-label="t('common.close')"
          :disabled="submitting"
          @click="emit('close')"
        />
      </div>
      <p class="desc">{{ t('admin.banModalDesc') }}</p>

      <form class="form" @submit.prevent="submit">
        <label class="field">
          <span>{{ t('admin.banReasonLabel') }}</span>
          <textarea
            v-model="reason"
            class="textarea"
            :maxlength="BAN_REASON_MAX"
            :placeholder="t('admin.banReasonPlaceholder')"
            data-testid="ban-reason-input"
          />
          <span class="counter">{{ [...reason].length }} / {{ BAN_REASON_MAX }}</span>
        </label>

        <label class="checkbox-row">
          <span class="checkbox-mark">
            <input v-model="hideAvatars" type="checkbox" data-testid="ban-hide-avatars" />
            <Icon name="check" :size="12" />
          </span>
          <span>{{ t('admin.banHideAvatars') }}</span>
        </label>

        <Transition name="notice">
          <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>
        </Transition>

        <div class="actions">
          <UiButton variant="secondary" :disabled="submitting" @click="emit('close')">
            {{ t('common.cancel') }}
          </UiButton>
          <UiButton type="submit" variant="danger-solid" :disabled="submitting" data-testid="ban-confirm-btn">
            {{ submitting ? t('admin.banning') : t('admin.banConfirm') }}
          </UiButton>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.head h2 {
  font-size: 18px;
  font-weight: 680;
}

.close-btn {
  width: 30px;
  padding: 0;
}

.desc {
  font-size: 13.5px;
  color: var(--text-2);
}

.form {
  display: grid;
  gap: 14px;
}

.field {
  display: grid;
  gap: 6px;
  font-size: 13.5px;
  font-weight: 600;
}

.counter {
  font-size: 12px;
  font-weight: 400;
  color: var(--text-3);
  justify-self: end;
}

.checkbox-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  font-size: 13.5px;
  line-height: 1.5;
  color: var(--text-2);
  cursor: pointer;
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
</style>
