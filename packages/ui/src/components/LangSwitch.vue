<script setup lang="ts">
import Icon from './Icon.vue';

withDefaults(
  defineProps<{
    /** Short label shown next to the icon (e.g. "EN" or "中"). */
    label?: string;
    /** Tooltip and default aria-label for the toggle button. */
    title?: string;
    /** Optional explicit aria-label (defaults to `title`). */
    ariaLabel?: string;
    size?: number;
  }>(),
  {
    label: 'EN',
    title: 'Switch language',
    size: 16,
  },
);

const emit = defineEmits<{
  toggle: [];
}>();
</script>

<template>
  <button type="button" class="lang" :title="title" :aria-label="ariaLabel ?? title" @click="emit('toggle')">
    <Icon name="languages" :size="size" />
    <span class="labels">
      <Transition name="swap">
        <span :key="label">{{ label }}</span>
      </Transition>
    </span>
  </button>
</template>

<style scoped>
.lang {
  height: 36px; display: inline-flex; align-items: center; gap: 6px; padding: 0 10px; border-radius: var(--radius-sm);
  border: 0; background: transparent; color: var(--text-2); cursor: pointer; font: inherit; font-size: 13px; font-weight: 600;
  transition: var(--control-transition);
}
.labels { display: grid; }
.labels > span { grid-area: 1 / 1; }
.lang:active { transform: scale(0.96); }
.lang:is(:hover, :focus-visible) { background: var(--surface-2); color: var(--text); }
</style>
