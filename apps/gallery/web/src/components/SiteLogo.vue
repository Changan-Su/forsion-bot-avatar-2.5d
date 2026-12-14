<script lang="ts">
interface RinTextures {
  back: string;
  hair: string;
  eyes: string;
  flat: string;
  face: string;
}

// Header and footer share the imports, but each waits for its own first frame.
let pending: Promise<RinTextures | undefined> | undefined;
function loadRin() {
  pending ??= Promise.all([import('@bot-avatar/core'), import('@bot-avatar/core/rin')])
    .then(() => (window as Window & { RIN_FRONT?: RinTextures }).RIN_FRONT)
    .catch(() => undefined);
  return pending;
}
</script>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import poster from '@/assets/rin-logo.webp?no-inline';

const rin = shallowRef<RinTextures>();
const painted = ref(false);
let cleanup: (() => void) | undefined;

onMounted(() => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (!window.customElements || !window.ResizeObserver || !window.WebGLRenderingContext) return;

  const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let disposed = false;
  let cancel: (() => void) | undefined;

  async function activate() {
    if (disposed || motion?.matches) return;
    const textures = await loadRin();
    if (!disposed && !motion?.matches) rin.value = textures;
  }

  function schedule() {
    if (disposed || motion?.matches) return;
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(activate);
      cancel = () => window.cancelIdleCallback?.(id);
    } else {
      const id = window.setTimeout(activate, 0);
      cancel = () => window.clearTimeout(id);
    }
  }

  function updateMotion() {
    cancel?.();
    if (motion?.matches) {
      rin.value = undefined;
      painted.value = false;
    } else if (document.readyState === 'complete') {
      schedule();
    } else {
      window.addEventListener('load', schedule, { once: true });
      cancel = () => window.removeEventListener('load', schedule);
    }
  }

  updateMotion();
  motion?.addEventListener?.('change', updateMotion);
  cleanup = () => {
    disposed = true;
    cancel?.();
    motion?.removeEventListener?.('change', updateMotion);
  };
});

onBeforeUnmount(() => cleanup?.());
</script>

<template>
  <RouterLink to="/" class="logo" aria-label="bot-avatar gallery">
    <span class="mark" aria-hidden="true">
      <img v-if="!painted" :src="poster" width="30" height="30" alt="" />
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
        @load="painted = true"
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

.mark img,
.mark bot-avatar {
  grid-area: 1 / 1;
  width: 30px;
  height: 30px;
  display: block;
}

.mark img + bot-avatar {
  visibility: hidden;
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
