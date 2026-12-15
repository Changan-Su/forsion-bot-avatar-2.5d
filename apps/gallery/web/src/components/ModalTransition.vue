<script setup lang="ts">
const emit = defineEmits<{ afterLeave: [] }>();
let trigger: HTMLElement | null = null;

function enter(backdrop: Element) {
  trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const initial = backdrop.querySelector<HTMLElement>('[autofocus]') ??
    backdrop.querySelector<HTMLElement>('.close-btn');
  initial?.focus({ preventScroll: true });
}

function leave(backdrop: Element) {
  // The backdrop still shields the page until both transitions finish.
  backdrop.querySelector('.modal-panel')?.setAttribute('inert', '');
}

function afterLeave() {
  if (trigger?.isConnected && document.activeElement === document.body) {
    trigger.focus({ preventScroll: true });
  }
  trigger = null;
  emit('afterLeave');
}
</script>

<template>
  <Transition name="modal" @enter="enter" @before-leave="leave" @after-leave="afterLeave">
    <slot />
  </Transition>
</template>
