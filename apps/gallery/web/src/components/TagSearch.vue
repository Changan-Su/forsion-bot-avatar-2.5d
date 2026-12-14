<script setup lang="ts">
import { Icon } from '@bot-avatar/ui';
import { useId, watch } from 'vue';
import { t } from '@/i18n';
import { useTagSuggestions, type SuggestionSettings } from '@/lib/tag-suggestions';

const props = defineProps<SuggestionSettings & {
  label: string;
  placeholder?: string;
  hashPrefix?: boolean;
  required?: boolean;
  disabled?: boolean;
}>();
const input = defineModel<string>({ required: true });
const emit = defineEmits<{ commit: [tag: string] }>();
const listId = useId();
const { options, active, open, composing, empty, commit, onKeydown } = useTagSuggestions(
  input, props, (value) => emit('commit', value),
);

watch(active, (index) => {
  if (index >= 0) document.getElementById(`${listId}-${index}`)?.scrollIntoView({ block: 'nearest' });
}, { flush: 'post' });
</script>

<template>
  <div class="tag-search">
    <Icon v-if="hashPrefix" name="hash" class="hash-prefix" />
    <input
      v-model="input"
      class="input"
      role="combobox"
      autocomplete="off"
      aria-autocomplete="list"
      :aria-label="label"
      :aria-expanded="options.length > 0"
      :aria-controls="listId"
      :aria-activedescendant="options[active] ? `${listId}-${active}` : undefined"
      :placeholder="placeholder || label"
      :required="required"
      :disabled="disabled"
      @focus="open = true"
      @input="open = true"
      @compositionstart="composing = true"
      @compositionend="composing = false"
      @keydown="onKeydown"
      @blur="commit()"
    />
    <div v-if="options.length" :id="listId" role="listbox" class="suggestions">
      <div
        v-for="({ tag, count }, index) in options"
        :id="`${listId}-${index}`"
        :key="tag"
        role="option"
        :aria-selected="active === index"
        @mousedown.prevent
        @click="commit(tag)"
      >
        <span>#{{ tag }}</span>
        <small>{{ t('home.tagCount', { count }) }}</small>
      </div>
    </div>
    <div v-else-if="searchOnly && empty" class="suggestions no-match" role="status">
      {{ t('home.noMatchingTags') }}
    </div>
  </div>
</template>

<style scoped>
.tag-search {
  position: relative;
  min-width: 0;
  flex: 1;
}

.hash-prefix {
  position: absolute;
  left: 12px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--text-2);
  pointer-events: none;
}

.hash-prefix + .input { padding-left: 34px; }

.suggestions {
  position: absolute;
  z-index: 10;
  inset: calc(100% + 4px) 0 auto;
  max-height: 230px;
  overflow-y: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  font-size: 14px;
}

[role='option'], .no-match {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  overflow-wrap: anywhere;
}

[role='option'] { cursor: pointer; }
[role='option']:hover, [aria-selected='true'] {
  background: var(--brand-soft);
  color: var(--brand-text);
}
small, .no-match { color: var(--text-3); }
small { flex: none; }
</style>
