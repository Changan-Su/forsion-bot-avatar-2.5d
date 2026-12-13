<script setup lang="ts">
import { computed } from 'vue';
import { useTheme, type Theme } from '../composables/theme';
import Icon from './Icon.vue';

const props = withDefaults(
  defineProps<{
    /** Controlled theme value; omit to use the shared `useTheme(storageKey)` controller. */
    theme?: Theme;
    /** localStorage key used when uncontrolled. Defaults to `'bot-avatar:theme'`. */
    storageKey?: string;
    toLightLabel?: string;
    toDarkLabel?: string;
    size?: number;
  }>(),
  {
    toLightLabel: 'Switch to light theme',
    toDarkLabel: 'Switch to dark theme',
    size: 17,
  },
);

const emit = defineEmits<{
  toggle: [next: Theme];
}>();

const controller = props.theme === undefined ? useTheme(props.storageKey) : null;
const current = computed<Theme>(() => props.theme ?? controller?.theme.value ?? 'light');
const label = computed(() => (current.value === 'dark' ? props.toLightLabel : props.toDarkLabel));

function onClick() {
  if (controller) {
    controller.toggleTheme();
    emit('toggle', controller.theme.value);
  } else {
    emit('toggle', current.value === 'dark' ? 'light' : 'dark');
  }
}
</script>

<template>
  <button type="button" class="icon-btn" :aria-label="label" :title="label" @click="onClick">
    <Icon :name="current === 'dark' ? 'sun' : 'moon'" :size="size" />
  </button>
</template>

<style scoped>
.icon-btn {
  width: 36px; height: 36px; display: grid; place-items: center; border-radius: var(--radius-sm);
  border: 0; background: transparent; color: var(--text-2); cursor: pointer; transition: background-color 0.15s, color 0.15s;
}
.icon-btn:hover { background: var(--surface-2); color: var(--text); }
</style>
