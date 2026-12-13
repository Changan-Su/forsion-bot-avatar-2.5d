<script setup lang="ts">
import { t } from '@/i18n';

withDefaults(
  defineProps<{
    title: string;
    description: string;
    confirmLabel?: string;
    danger?: boolean;
    busy?: boolean;
    error?: string;
  }>(),
  {
    confirmLabel: '',
    danger: false,
    busy: false,
    error: '',
  },
);

const emit = defineEmits<{ close: []; confirm: [] }>();
</script>

<template>
  <div class="modal-backdrop" role="dialog" aria-modal="true" @click.self="!busy && emit('close')">
    <div class="modal-panel">
      <div class="head">
        <h2>{{ title }}</h2>
        <button type="button" class="btn btn-ghost btn-sm" :disabled="busy" @click="emit('close')">✕</button>
      </div>
      <p class="desc">{{ description }}</p>
      <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>
      <div class="actions">
        <button type="button" class="btn" :disabled="busy" @click="emit('close')">
          {{ t('common.cancel') }}
        </button>
        <button
          type="button"
          class="btn"
          :class="danger ? 'btn-danger-solid' : 'btn-primary'"
          :disabled="busy"
          @click="emit('confirm')"
        >
          {{ confirmLabel || t('common.confirm') }}
        </button>
      </div>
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
  font-weight: 700;
}
.desc {
  font-size: 14px;
  color: var(--text-2);
  line-height: 1.6;
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
</style>
