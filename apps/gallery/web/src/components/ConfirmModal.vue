<script setup lang="ts">
import { UiButton } from '@bot-avatar/ui';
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
  <div
    class="modal-backdrop" role="dialog" aria-modal="true"
    @click.self="!busy && emit('close')"
    @keydown.esc.stop="!$event.isComposing && !busy && emit('close')"
  >
    <div class="modal-panel">
      <div class="head">
        <h2>{{ title }}</h2>
        <UiButton
          variant="ghost"
          size="sm"
          icon="x"
          class="close-btn"
          :aria-label="t('common.close')"
          :disabled="busy"
          @click="emit('close')"
        />
      </div>
      <p class="desc">{{ description }}</p>
      <Transition name="notice">
        <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>
      </Transition>
      <div class="actions">
        <UiButton variant="secondary" :disabled="busy" @click="emit('close')">
          {{ t('common.cancel') }}
        </UiButton>
        <UiButton
          :variant="danger ? 'danger-solid' : 'primary'"
          :disabled="busy"
          @click="emit('confirm')"
        >
          {{ confirmLabel || t('common.confirm') }}
        </UiButton>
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
  font-weight: 680;
}

.close-btn {
  width: 30px;
  padding: 0;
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
