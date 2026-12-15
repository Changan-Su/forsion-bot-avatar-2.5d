<script setup lang="ts">
import { Icon, UiButton } from '@bot-avatar/ui';
import { ref } from 'vue';
import { MAX_PACK_BYTES, checkPack, type CheckedPack } from '@shared/validate';
import { formatBytes, t } from '@/i18n';

withDefaults(
  defineProps<{
    hasPack?: boolean;
    compact?: boolean;
  }>(),
  {
    hasPack: false,
    compact: false,
  },
);

const emit = defineEmits<{
  loaded: [pack: CheckedPack, filename: string];
  error: [message: string];
}>();

const fileInput = ref<HTMLInputElement | null>(null);
const dragging = ref(false);
const localError = ref('');

async function processFile(file: File) {
  localError.value = '';
  if (file.size > MAX_PACK_BYTES) {
    const msg = t('publish.fileTooLarge', { size: formatBytes(file.size) });
    localError.value = msg;
    emit('error', msg);
    return;
  }

  let parsed: unknown;
  try {
    const text = await file.text();
    parsed = JSON.parse(text);
  } catch {
    const msg = t('publish.invalidJson');
    localError.value = msg;
    emit('error', msg);
    return;
  }

  const checked = checkPack(parsed);
  if (!checked.ok) {
    const msg = t('publish.packInvalid', { message: checked.message });
    localError.value = msg;
    emit('error', msg);
    return;
  }

  emit('loaded', checked.value, file.name);
}

function onInputChange(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) {
    void processFile(file);
  }
  input.value = '';
}

function onDrop(e: DragEvent) {
  dragging.value = false;
  const file = e.dataTransfer?.files?.[0];
  if (file) {
    void processFile(file);
  }
}

function openPicker() {
  fileInput.value?.click();
}
</script>

<template>
  <div class="drop-wrap">
    <div
      class="dropzone"
      :class="{ dragging, compact }"
      role="button"
      tabindex="0"
      @click="openPicker"
      @keydown.enter.prevent="openPicker"
      @keydown.space.prevent="openPicker"
      @dragover.prevent="dragging = true"
      @dragleave.prevent="dragging = false"
      @drop.prevent="onDrop"
    >
      <input
        ref="fileInput"
        type="file"
        accept=".json,application/json"
        class="sr-only"
        data-testid="pack-file-input"
        @change="onInputChange"
      />
      <div class="drop-icon" aria-hidden="true">
        <Icon name="upload" :size="18" />
      </div>
      <p class="drop-title">{{ t('publish.dropTitle') }}</p>
      <p class="drop-hint">{{ t('publish.dropHint') }}</p>
      <UiButton size="sm" variant="secondary" @click.stop="openPicker">
        {{ hasPack ? t('publish.replaceFile') : t('publish.chooseFile') }}
      </UiButton>
    </div>
    <Transition name="notice">
      <p v-if="localError" class="alert alert-error" role="alert">{{ localError }}</p>
    </Transition>
  </div>
</template>

<style scoped>
.drop-wrap {
  display: grid;
  gap: 10px;
}

.dropzone {
  display: grid;
  justify-items: center;
  gap: 8px;
  text-align: center;
  padding: 26px 18px;
  border-radius: var(--radius-lg);
  border: 1.5px dashed var(--border-strong);
  background: var(--bg-soft);
  cursor: pointer;
  transition: var(--control-transition);
}

.dropzone.compact {
  padding: 18px 16px;
}

.dropzone:active { transform: scale(0.995); }
.dropzone:focus-visible,
.dropzone:hover,
.dropzone.dragging {
  border-color: var(--brand);
  background: var(--brand-soft);
}

.drop-icon {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--brand-text);
}

.drop-title {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text);
}

.drop-hint {
  font-size: 12.5px;
  color: var(--text-3);
}
</style>
