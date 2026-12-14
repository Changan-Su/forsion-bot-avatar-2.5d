import { computed, ref, watch, type Ref } from 'vue';
import { searchCompletion } from '@shared/search';
import type { TagsResponse } from '@shared/types';
import { api } from './api';

export interface SuggestionSettings {
  exclude?: string[];
  multiple?: boolean;
  avatarSearch?: boolean;
}

export function useTagSuggestions(
  input: Ref<string>,
  props: SuggestionSettings,
  onCommit: (value: string) => void,
  onSearch?: (query: string, tag?: string) => void,
) {
  const caret = ref<number>();
  const completion = computed(() => searchCompletion(input.value, caret.value));
  const query = computed(() => {
    if (props.avatarSearch) return completion.value.text;
    return props.multiple ? input.value.split(/[,，\n]/).at(-1)! : input.value;
  });
  const results = ref<TagsResponse['tags']>([]);
  const active = ref(-1);
  const open = ref(false);
  const composing = ref(false);
  const empty = ref(false);

  watch([query, open, composing], ([text, visible, busy], _, onCleanup) => {
    results.value = [];
    active.value = -1;
    empty.value = false;
    if (!visible || busy || !text.trim()) return;

    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const { tags } = await api.listTags(12, text.trim());
        if (stale) return;
        results.value = tags;
        empty.value = !tags.length;
      } catch {
        // A failed lookup should never prevent entering a new tag.
      }
    }, 200);
    onCleanup(() => {
      stale = true;
      clearTimeout(timer);
    });
  });

  const options = computed(() => results.value.filter(({ tag }) => !props.exclude?.includes(tag)).slice(0, 6));

  function commit(tag?: string) {
    open.value = false;
    if (composing.value) return;
    if (props.avatarSearch) {
      if (tag) onSearch?.(completion.value.remaining, tag);
      return;
    }
    // Completing the last word of a comma-separated paste keeps preceding tags.
    const prefix = props.multiple ? input.value.slice(0, input.value.length - query.value.length) : '';
    onCommit(tag ? prefix + tag : input.value);
  }

  function clearSearch(field?: Pick<HTMLInputElement, 'focus'>) {
    if (!props.avatarSearch || composing.value) return;
    field?.focus();
    open.value = false;
    onSearch?.('');
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.isComposing || composing.value || e.keyCode === 229) return;
    const count = options.value.length;
    if (e.key === 'Escape') {
      open.value = false;
    } else if (count && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const down = e.key === 'ArrowDown';
      active.value = active.value < 0 ? (down ? 0 : count - 1) : (active.value + (down ? 1 : -1) + count) % count;
    } else if (e.key === 'Enter' || (props.multiple && [',', '，'].includes(e.key))) {
      e.preventDefault();
      const tag = e.key === 'Enter' ? options.value[active.value]?.tag : undefined;
      if (props.avatarSearch && !tag) {
        open.value = false;
        onSearch?.(input.value);
      } else {
        commit(tag);
      }
    }
  }

  return { options, active, open, composing, empty, caret, commit, clearSearch, onKeydown };
}
