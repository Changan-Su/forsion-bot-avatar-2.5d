<script setup lang="ts">
import UiButton from './UiButton.vue';
import { useCopy } from '../composables/copy';

/** A button that copies `text`; its label turns into `copiedLabel` for a moment. */
const props = withDefaults(
  defineProps<{
    text: string;
    label?: string;
    copiedLabel?: string;
    variant?: 'primary' | 'secondary' | 'soft' | 'ghost';
    size?: 'sm' | 'md';
  }>(),
  {
    label: 'Copy',
    copiedLabel: 'Copied',
    variant: 'secondary',
    size: 'md',
  },
);

const { copied, copy } = useCopy();
</script>

<template>
  <UiButton :variant="variant" :size="size" :icon="copied ? 'check' : 'copy'" @click="copy(props.text)">
    <span aria-live="polite">{{ copied ? copiedLabel : label }}</span>
  </UiButton>
</template>
