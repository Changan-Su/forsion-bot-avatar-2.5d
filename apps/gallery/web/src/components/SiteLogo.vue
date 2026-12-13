<script setup lang="ts">
import '@bot-avatar/core';
import '@bot-avatar/core/rin';

interface RinTextures {
  back: string;
  hair: string;
  eyes: string;
  flat: string;
  face: string;
}

const rin =
  typeof window !== 'undefined'
    ? (window as unknown as { RIN_FRONT?: RinTextures }).RIN_FRONT
    : undefined;
</script>

<template>
  <RouterLink to="/" class="logo" aria-label="bot-avatar gallery">
    <span class="mark" aria-hidden="true">
      <bot-avatar
        v-if="rin"
        rig="rin"
        :src="rin.face"
        :eyes="rin.eyes"
        :hair="rin.hair"
        :back="rin.back"
        :fallback="rin.flat"
        track="page"
        blink="off"
      />
    </span>
    <span class="word">bot-avatar</span>
    <span class="ver">gallery</span>
  </RouterLink>
</template>

<style scoped>
.logo {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  color: var(--text);
  font-weight: 720;
  font-size: 16px;
  letter-spacing: -0.02em;
  white-space: nowrap;
}

.mark {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  overflow: visible;
  background: radial-gradient(circle at 50% 40%, var(--brand-soft), transparent 70%);
}

.mark :deep(bot-avatar) {
  width: 30px;
  display: block;
}

.ver {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-3);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 1px 7px;
  letter-spacing: 0;
}

.word {
  white-space: nowrap;
}

@media (max-width: 520px) {
  .ver {
    display: none;
  }
}

@media (max-width: 360px) {
  .word {
    display: none;
  }
}
</style>
