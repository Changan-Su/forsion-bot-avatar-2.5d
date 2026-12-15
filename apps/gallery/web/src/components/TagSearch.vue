<script setup lang="ts">
import { Icon } from '@bot-avatar/ui';
import { ref, useId, watch } from 'vue';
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
const emit = defineEmits<{ commit: [tag: string]; search: [query: string, tag?: string] }>();
const field = ref<HTMLInputElement>();
const listId = useId();
const { options, active, open, composing, empty, caret, commit, clearSearch, onKeydown } = useTagSuggestions(
  input, props, (value) => emit('commit', value), (query, tag) => emit('search', query, tag),
);

function disableSuggestions(el: Element) {
  el.setAttribute('inert', '');
  el.setAttribute('aria-hidden', 'true');
}

function trackCaret() {
  if (props.avatarSearch) caret.value = field.value?.selectionStart ?? undefined;
}

watch(active, (index) => {
  if (index >= 0) document.getElementById(`${listId}-${index}`)?.scrollIntoView({ block: 'nearest' });
}, { flush: 'post' });
</script>

<template>
  <div class="tag-search">
    <Icon v-if="avatarSearch" name="search" class="search-prefix" :size="17" />
    <Icon v-else-if="hashPrefix" name="hash" class="hash-prefix" />
    <input
      ref="field"
      v-model="input"
      :enterkeyhint="avatarSearch ? 'search' : undefined"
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
      @focus="trackCaret(); open = true"
      @input="trackCaret(); open = true"
      @click="trackCaret"
      @keyup="trackCaret"
      @compositionstart="composing = true"
      @compositionend="composing = false"
      @keydown="onKeydown"
      @blur="commit()"
    />
    <Transition name="notice">
      <button
        v-if="avatarSearch && input"
        type="button"
        class="clear-search"
        :aria-label="t('home.clearSearch')"
        @mousedown.prevent
        @click="clearSearch(field)"
      >
        <Icon name="x" :size="16" />
      </button>
    </Transition>
    <Transition name="popover" @before-leave="disableSuggestions">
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
      <div v-else-if="avatarSearch && empty" class="suggestions no-match" role="status">
        {{ t('home.noMatchingTags') }}
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.tag-search {
  position: relative;
  min-width: 0;
  flex: 1;
}

.search-prefix, .hash-prefix {
  position: absolute;
  left: 12px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--text-2);
  pointer-events: none;
}

.hash-prefix + .input { padding-left: 34px; }
.search-prefix + .input { padding-inline: 38px; }

.clear-search {
  position: absolute;
  top: 50%;
  right: 4px;
  translate: 0 -50%;
  transition: var(--control-transition);
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  color: var(--text-2);
  background: transparent;
  cursor: pointer;
}
.clear-search:active { transform: scale(0.94); }
.clear-search:is(:hover, :focus-visible) { color: var(--text); background: var(--surface-2); }

.suggestions {
  position: absolute;
  z-index: 10;
  transform-origin: top left;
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

[role='option'] { cursor: pointer; transition: var(--control-transition); }
[role='option']:active { transform: scale(0.99); }
[role='option']:hover, [aria-selected='true'] {
  background: var(--brand-soft);
  color: var(--brand-text);
}
small, .no-match { color: var(--text-3); }
small { flex: none; }
</style>
