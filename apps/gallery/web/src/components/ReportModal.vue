<script setup lang="ts">
import { UiButton } from '@bot-avatar/ui';
import { ref } from 'vue';
import type { ReportReason } from '@shared/types';
import { REPORT_DETAIL_MAX, REPORT_REASONS } from '@shared/validate';
import { t } from '@/i18n';
import { ApiClientError, api } from '@/lib/api';

const props = defineProps<{
  avatarId: string;
}>();

const emit = defineEmits<{ close: []; submitted: [] }>();

const reason = ref<ReportReason>('copyright');
const detail = ref('');
const submitting = ref(false);
const error = ref('');

async function submit() {
  if (submitting.value) return;
  submitting.value = true;
  error.value = '';
  try {
    await api.reportAvatar(props.avatarId, {
      reason: reason.value,
      detail: detail.value.trim(),
    });
    emit('submitted');
    emit('close');
  } catch (err) {
    if (err instanceof ApiClientError && err.code === 'conflict') {
      error.value = t('detail.reportDuplicate');
    } else {
      error.value = (err as Error).message || t('common.unknownError');
    }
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
        <h2>{{ t('detail.reportModalTitle') }}</h2>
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
      <p class="desc">{{ t('detail.reportModalDesc') }}</p>

      <form class="form" @submit.prevent="submit">
        <fieldset class="reason-group">
          <legend>{{ t('detail.reportReasonLabel') }}</legend>
          <label v-for="r in REPORT_REASONS" :key="r" class="radio-row">
            <input v-model="reason" type="radio" name="reason" :value="r" />
            <span>{{ t(`common.reportReason.${r}`) }}</span>
          </label>
        </fieldset>

        <label class="field">
          <span>{{ t('detail.reportDetailLabel') }}</span>
          <textarea
            v-model="detail"
            class="textarea"
            :maxlength="REPORT_DETAIL_MAX"
            :placeholder="t('detail.reportDetailPlaceholder')"
          />
          <span class="counter">{{ [...detail].length }} / {{ REPORT_DETAIL_MAX }}</span>
        </label>

        <Transition name="notice">
          <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>
        </Transition>

        <div class="actions">
          <UiButton variant="secondary" :disabled="submitting" @click="emit('close')">
            {{ t('common.cancel') }}
          </UiButton>
          <UiButton type="submit" variant="danger-solid" :disabled="submitting">
            {{ submitting ? t('detail.reportSubmitting') : t('detail.reportSubmit') }}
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

.reason-group {
  border: none;
  padding: 0;
  margin: 0;
  display: grid;
  gap: 8px;
}

.reason-group legend {
  font-size: 13.5px;
  font-weight: 600;
  margin-bottom: 6px;
}

.radio-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: 14px;
}

.radio-row:has(input:checked) {
  border-color: var(--brand);
  background: var(--brand-soft);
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

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
</style>
