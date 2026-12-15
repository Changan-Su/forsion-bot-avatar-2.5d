<script setup lang="ts">
import { Icon, UiButton } from '@bot-avatar/ui';
import { computed } from 'vue';
import { TAGS_MAX, TAG_MAX, checkTag, checkTags } from '@shared/validate';
import { t } from '@/i18n';
import { splitTags } from '@/lib/avatar-tags';
import TagSearch from './TagSearch.vue';

const props = defineProps<{ identity: string[] }>();
const tags = defineModel<string[]>({ required: true });
const input = defineModel<string>('pending', { required: true });
const selected = computed(() => [...new Set([...props.identity, ...tags.value])]);
const full = computed(() => selected.value.length >= TAGS_MAX);
const error = computed(() => validateInput(input.value).error);

function validateInput(text: string) {
  const parts = splitTags(text);
  if (parts.some((part) => !checkTag(part).ok)) {
    return { error: t('publish.invalidTag', { max: TAG_MAX }) };
  }
  const checked = checkTags([...selected.value, ...parts]);
  if (!checked.ok) return { error: t('publish.tooManyTags', { max: TAGS_MAX }) };
  if (checked.value.includes('original') && !props.identity.includes('original')) {
    return { error: t('publish.reservedTag') };
  }
  return { tags: checked.value.filter((tag) => !props.identity.includes(tag)) };
}

function disableChip(el: Element) {
  el.setAttribute('inert', '');
}

function addCurrent(text: string) {
  if (!text) return;
  const result = validateInput(text);
  if (!result.tags) {
    input.value = text;
    return;
  }
  tags.value = result.tags;
  input.value = '';
}
</script>

<template>
  <div class="tag-input">
    <TransitionGroup tag="div" name="notice" class="chips" @before-leave="disableChip">
      <span v-for="tag in tags" :key="tag" class="tag-chip active">
        <span>#{{ tag }}</span>
        <button
          type="button"
          class="remove-btn"
          :aria-label="t('publish.removeTag', { tag })"
          @click="tags = tags.filter((item) => item !== tag)"
        >
          <Icon name="x" :size="12" />
        </button>
      </span>
    </TransitionGroup>

    <div class="entry">
      <TagSearch
        v-model="input"
        multiple
        :label="t('publish.tagsLabel')"
        :exclude="[...selected, 'original']"
        :disabled="full && !input"
        :placeholder="t('publish.tagsPlaceholder')"
        @commit="addCurrent"
      />
      <UiButton
        variant="secondary"
        :disabled="!input.trim() || !!error"
        @mousedown.prevent
        @click="addCurrent(input)"
      >
        {{ t('publish.tagsAdd') }}
      </UiButton>
    </div>

    <Transition name="notice">
      <p v-if="error" class="err" role="alert">{{ error }}</p>
    </Transition>
    <p class="hint">
      {{ t('publish.tagsHint', { max: TAGS_MAX, length: TAG_MAX }) }} ({{ selected.length }} / {{ TAGS_MAX }})
    </p>
  </div>
</template>

<style scoped>
.tag-input {
  display: grid;
  gap: 8px;
}

.chips:empty { display: none; }

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.tag-chip {
  max-width: 100%;
  height: auto;
  min-height: 28px;
  overflow-wrap: anywhere;
}

.remove-btn {
  display: inline-grid;
  place-items: center;
  border: none;
  background: transparent;
  color: inherit;
  padding: 2px;
  cursor: pointer;
  border-radius: 50%;
  transition: var(--control-transition);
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
