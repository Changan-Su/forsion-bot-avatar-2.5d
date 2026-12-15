<script setup lang="ts" generic="T extends string | number">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

/** A row of mutually exclusive options (a radio group that looks like tabs). */
const props = defineProps<{ options: { value: T; label: string }[]; label?: string; size?: 'sm' | 'md' }>();
const model = defineModel<T>({ required: true });

// A fixed basis lets non-uniform options share a transform-only indicator.
const basis = 64;
const group = ref<HTMLElement>();
const indicator = ref<{ left: number; scale: number }>();
let observer: ResizeObserver | undefined;

function measure() {
  const host = group.value;
  if (!host?.querySelector) return;
  const selected = host.querySelector<HTMLButtonElement>('button.on');
  if (!selected || !selected.offsetWidth) {
    indicator.value = undefined;
    return;
  }
  // Measure in scroll-content coordinates so scrolling needs no listener.
  const rect = selected.getBoundingClientRect();
  indicator.value = {
    left: rect.left - host.getBoundingClientRect().left - host.clientLeft + host.scrollLeft,
    scale: rect.width / basis,
  };
}

function observeOptions() {
  if (!group.value?.querySelectorAll) return;
  observer?.disconnect();
  for (const button of group.value.querySelectorAll('button')) observer?.observe(button);
  measure();
}

onMounted(() => {
  if (typeof ResizeObserver !== 'undefined') observer = new ResizeObserver(measure);
  observeOptions();
});
watch(() => props.options, observeOptions, { deep: true, flush: 'post' });
watch([model, () => props.size], measure, { flush: 'post' });
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <div ref="group" class="seg" :class="[size ?? 'md', { measured: indicator }]" role="radiogroup" :aria-label="label">
    <span
      v-if="indicator" aria-hidden="true" class="indicator"
      :style="{ width: basis + 'px', '--x': indicator.left + 'px', '--scale': indicator.scale }"
    />
    <button
      v-for="o in options" :key="o.value" type="button" role="radio" :aria-checked="model === o.value"
      :class="{ on: model === o.value }" @click="model = o.value"
    >{{ o.label }}</button>
  </div>
</template>

<style scoped>
.seg {
  position: relative; display: inline-flex; gap: 2px; padding: 3px; border-radius: calc(var(--radius-sm) + 2px);
  background: var(--surface-2); border: 1px solid var(--border); max-width: 100%; overflow-x: auto;
}
button {
  position: relative; flex: none; height: 28px; padding: 0 12px; border: 0; border-radius: var(--radius-xs); background: transparent;
  font: inherit; font-size: 13px; font-weight: 550; color: var(--text-2); cursor: pointer; white-space: nowrap;
  transition: var(--control-transition);
}
button:is(:hover, :focus-visible, .on) { color: var(--text); }
button:active { transform: translateY(0.5px); }
.indicator, .seg:not(.measured) button.on {
  background: var(--surface);
  box-shadow: var(--shadow-sm), 0 0 0 1px var(--border);
}
:root[data-theme="dark"] .indicator,
:root[data-theme="dark"] .seg:not(.measured) button.on { background: var(--surface-3); }
.indicator {
  position: absolute; inset: 3px auto 3px 0; pointer-events: none;
  border-radius: calc(var(--radius-xs) / var(--scale)) / var(--radius-xs);
  transform-origin: left center;
  transform: translateX(var(--x)) scaleX(var(--scale));
  transition: transform var(--dur-base) var(--ease-out), background-color var(--dur-fast);
}
.sm button { height: 24px; padding: 0 9px; font-size: 12.5px; }
</style>
