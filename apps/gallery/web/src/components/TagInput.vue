<script setup lang="ts">
import { Icon, UiButton } from '@bot-avatar/ui';
import { ref } from 'vue';
import { TAGS_MAX, checkTags, normalizeTag } from '@shared/validate';
import { t } from '@/i18n';

const props = defineProps<{
  modelValue: string[];
}>();

const emit = defineEmits<{
  'update:modelValue': [tags: string[]];
}>();

const input = ref('');
const error = ref('');

function addCurrent() {
  const parts = input.value
    .split(/[,，\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length) return;

  const candidate = [...props.modelValue];
  for (const raw of parts) {
    const normalized = normalizeTag(raw);
    if (!normalized) continue;
    if (!candidate.includes(normalized)) candidate.push(normalized);
  }

  const checked = checkTags(candidate);
  if (!checked.ok) {
    error.value = checked.message;
    return;
  }
  error.value = '';
  input.value = '';
  emit('update:modelValue', checked.value);
}

function removeTag(tag: string) {
  error.value = '';
  emit(
    'update:modelValue',
    props.modelValue.filter((item) => item !== tag),
  );
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' || e.key === ',') {
    e.preventDefault();
    addCurrent();
  }
}
</script>

<template>
  <div class="tag-input">
    <div v-if="modelValue.length" class="chips">
      <span v-for="tag in modelValue" :key="tag" class="tag-chip active">
        <span>#{{ tag }}</span>
        <button
          type="button"
          class="remove-btn"
          :aria-label="`Remove ${tag}`"
          @click="removeTag(tag)"
        >
          <Icon name="x" :size="12" />
        </button>
      </span>
    </div>

    <div class="entry">
      <input
        v-model="input"
        type="text"
        class="input"
        :disabled="modelValue.length >= TAGS_MAX"
        :placeholder="t('publish.tagsPlaceholder')"
        @keydown="onKeydown"
        @blur="addCurrent"
      />
      <UiButton
        variant="secondary"
        :disabled="!input.trim() || modelValue.length >= TAGS_MAX"
        @click="addCurrent"
      >
        {{ t('publish.tagsAdd') }}
      </UiButton>
    </div>

    <p v-if="error" class="err" role="alert">{{ error }}</p>
    <p class="hint">
      {{ t('publish.tagsHint', { max: TAGS_MAX }) }} ({{ modelValue.length }} / {{ TAGS_MAX }})
    </p>
  </div>
</template>

<style scoped>
.tag-input {
  display: grid;
  gap: 8px;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.remove-btn {
  display: inline-grid;
  place-items: center;
  border: none;
  background: transparent;
  color: inherit;
  padding: 2px;
  cursor: pointer;
}

.entry {
  display: flex;
  gap: 8px;
}

.err {
  font-size: 13px;
  color: var(--danger);
}

.hint {
  font-size: 12.5px;
  color: var(--text-3);
}
</style>
