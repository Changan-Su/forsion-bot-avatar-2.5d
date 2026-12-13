<script lang="ts">
export type DefaultAvatarAction = 'blink' | 'nod' | 'shake' | 'happy' | 'angry';

export interface ActionBarItem<T extends string = string> {
  value: T;
  label: string;
}

export const DEFAULT_ACTION_ITEMS: readonly ActionBarItem<DefaultAvatarAction>[] = [
  { value: 'blink', label: 'Blink' },
  { value: 'nod', label: 'Nod' },
  { value: 'shake', label: 'Shake' },
  { value: 'happy', label: 'Happy' },
  { value: 'angry', label: 'Angry' },
];
</script>

<script setup lang="ts" generic="T extends string = DefaultAvatarAction">
import { computed } from 'vue';
import UiButton from './UiButton.vue';

/** One button per action, played on `target` (a <BotAvatar> ref) and emitted via `@play`. */
const props = defineProps<{
  target?: { play(a: T): unknown } | null;
  actions?: readonly ActionBarItem<T>[];
  label?: string;
  center?: boolean;
}>();

const emit = defineEmits<{
  play: [action: T];
}>();

const items = computed(() => props.actions ?? (DEFAULT_ACTION_ITEMS as unknown as readonly ActionBarItem<T>[]));

function trigger(action: T) {
  props.target?.play(action);
  emit('play', action);
}
</script>

<template>
  <div class="acts" :class="{ center }" role="group" :aria-label="label ?? 'Actions'">
    <UiButton v-for="a in items" :key="a.value" size="sm" variant="soft" @click="trigger(a.value)">{{ a.label }}</UiButton>
  </div>
</template>

<style scoped>
.acts { display: flex; flex-wrap: wrap; gap: 6px; }
.center { justify-content: center; }
</style>
