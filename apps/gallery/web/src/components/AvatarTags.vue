<script setup lang="ts">
import { computed } from 'vue';
import { TAG_MAX, checkTag } from '@shared/validate';
import { t } from '@/i18n';
import { chooseOrigin, draftIdentity, type TagDraft } from '@/lib/avatar-tags';
import TagInput from './TagInput.vue';
import TagSearch from './TagSearch.vue';

const draft = defineModel<TagDraft>({ required: true });
const identity = computed(() => draftIdentity(draft.value));
const fields = ['sourceTag', 'characterTag'] as const;

// A leaving subtree is still in the form until Vue removes it.
function disableFields(el: Element) {
  el.setAttribute('inert', '');
  el.querySelector('fieldset')?.setAttribute('disabled', '');
}

function tagError(raw: string) {
  if (!raw) return '';
  const checked = checkTag(raw);
  if (!checked.ok) return t('publish.invalidTag', { max: TAG_MAX });
  return checked.value === 'original' ? t('publish.reservedTag') : '';
}

function commitIdentity(field: typeof fields[number], raw: string) {
  const checked = checkTag(raw);
  draft.value[field] = checked.ok ? checked.value : raw;
  if (checked.ok) draft.value.tags = draft.value.tags.filter((tag) => tag !== checked.value);
}
</script>

<template>
  <div class="avatar-tags">
    <fieldset>
      <legend>{{ t('publish.originLabel') }} *</legend>
      <div class="choices">
        <label v-for="original in [true, false]" :key="String(original)" :class="{ chosen: draft.isOriginal === original }">
          <input
            type="radio"
            name="origin"
            required
            :value="String(original)"
            :checked="draft.isOriginal === original"
            @change="chooseOrigin(draft, original)"
          />
          {{ original ? t('publish.original') : t('publish.fan') }}
          <span v-if="original" class="tag-chip" :class="{ active: draft.isOriginal }">#original</span>
        </label>
      </div>
    </fieldset>
    <Transition name="origin" @before-leave="disableFields">
      <div v-if="draft.isOriginal === null" key="hint" class="origin-extra">
        <div class="origin-content">
          <p class="hint">{{ t('publish.chooseOrigin') }}</p>
        </div>
      </div>
      <div v-else-if="!draft.isOriginal" key="fields" class="origin-extra">
        <div class="origin-content">
          <fieldset class="fields">
            <div v-for="field in fields" :key="field" class="field">
              <span>{{ t(`publish.${field}`) }} *</span>
              <TagSearch
                v-model="draft[field]"
                required
                hash-prefix
                :label="t(`publish.${field}`)"
                :placeholder="field === 'sourceTag' ? 'yuru-camp' : 'nadeshiko'"
                :exclude="['original']"
                @commit="commitIdentity(field, $event)"
              />
              <Transition name="notice">
                <p v-if="tagError(draft[field])" role="alert">{{ tagError(draft[field]) }}</p>
              </Transition>
            </div>
          </fieldset>
        </div>
      </div>
    </Transition>
    <div class="field">
      <span>{{ t('publish.tagsLabel') }}</span>
      <TagInput v-model="draft.tags" v-model:pending="draft.pending" :identity="identity" />
    </div>
  </div>
</template>

<style scoped>
.avatar-tags, .field { display: grid; min-width: 0; }
.avatar-tags > .field { margin-top: 14px; }
.field { gap: 7px; }
.field > span, legend { font-size: 13.5px; font-weight: 600; }
fieldset { margin: 0; padding: 0; border: none; min-width: 0; }
legend { margin-bottom: 7px; padding: 0; }
.choices, .fields {
  display: grid;
  gap: 10px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr));
  align-items: start;
}
.choices { align-items: stretch; }
.choices label {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font-size: 13.5px;
  cursor: pointer;
}
.choices .chosen { background: var(--brand-soft); border-color: var(--brand); }
/* Clip only while folding. An open TagSearch must overflow its row. */
.origin-extra { display: grid; grid-template-rows: 1fr; }
.origin-content { min-height: 0; }
.origin-content > * { margin-top: 14px; }
.origin-enter-active, .origin-leave-active {
  overflow: hidden;
  transition: grid-template-rows var(--dur-base) var(--ease-out), opacity var(--dur-base) var(--ease-out);
}
.origin-enter-from, .origin-leave-to { grid-template-rows: 0fr; opacity: 0; }
.hint, [role='alert'] { font-size: 13px; color: var(--text-3); }
[role='alert'] { color: var(--danger); }
</style>
