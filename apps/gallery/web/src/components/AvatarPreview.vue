<script setup lang="ts">
import '@bot-avatar/core';
import type { AvatarAction, AvatarPack as CoreAvatarPack, BotAvatarElement } from '@bot-avatar/core';
import { onBeforeUnmount, ref, watch } from 'vue';
import type { AvatarPack } from '@shared/types';
import { t } from '@/i18n';

const props = withDefaults(
  defineProps<{
    /** Same-origin URL to a pack JSON (e.g. /api/avatars/:id/pack). */
    packUrl?: string | null;
    /** In-memory validated pack (used by Publish and Edit previews). */
    pack?: AvatarPack | null;
    /** Whether to show interactive action buttons below the avatar. */
    showActions?: boolean;
    /** Hint text shown under the stage. */
    hint?: string;
  }>(),
  {
    packUrl: null,
    pack: null,
    showActions: true,
    hint: '',
  },
);

const ACTIONS: readonly AvatarAction[] = ['blink', 'nod', 'shake', 'happy', 'angry'];

const avatarEl = ref<BotAvatarElement | null>(null);
const rigId = ref<string | null>(null);
let seq = 0;

function cleanupRig(id: string | null) {
  if (!id || typeof window === 'undefined' || !window.BotAvatar) return;
  try {
    window.BotAvatar.undefine(id);
  } catch {
    // ignore cleanup errors
  }
}

watch(
  () => props.pack,
  (nextPack) => {
    const prev = rigId.value;
    if (nextPack && typeof window !== 'undefined' && window.BotAvatar) {
      const nextId = `gallery-preview-${Date.now()}-${++seq}`;
      // Convert nullable optional layers to undefined for @bot-avatar/core compatibility
      const layers: CoreAvatarPack['layers'] = {
        face: nextPack.layers.face,
        ...(nextPack.layers.back ? { back: nextPack.layers.back } : {}),
        ...(nextPack.layers.hair ? { hair: nextPack.layers.hair } : {}),
        ...(nextPack.layers.eyes ? { eyes: nextPack.layers.eyes } : {}),
        ...(nextPack.layers.flat ? { flat: nextPack.layers.flat } : {}),
      };
      const corePack: CoreAvatarPack = {
        format: nextPack.format,
        version: nextPack.version,
        ...(nextPack.name !== undefined ? { name: nextPack.name } : {}),
        ...(nextPack.created !== undefined ? { created: nextPack.created } : {}),
        rig: nextPack.rig,
        layers,
        ...(nextPack.meta !== undefined ? { meta: nextPack.meta } : {}),
      };
      window.BotAvatar.define(nextId, corePack);
      rigId.value = nextId;
    } else {
      rigId.value = null;
    }
    if (prev) {
      // Defer undefine slightly so the DOM element switches to the new rig first
      queueMicrotask(() => cleanupRig(prev));
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  cleanupRig(rigId.value);
  rigId.value = null;
});

function playAction(action: AvatarAction) {
  avatarEl.value?.play(action);
}
</script>

<template>
  <div class="stage">
    <div class="dots" aria-hidden="true" />
    <div class="glow" aria-hidden="true" />
    <div class="content">
      <bot-avatar
        v-if="rigId"
        ref="avatarEl"
        :key="rigId"
        class="avatar-el"
        :rig="rigId"
        track="page"
      />
      <bot-avatar
        v-else-if="packUrl"
        ref="avatarEl"
        :key="packUrl"
        class="avatar-el"
        :pack="packUrl"
        track="page"
      />
      <div v-else class="placeholder">
        <slot name="empty" />
      </div>
    </div>

    <div v-if="(rigId || packUrl) && (showActions || hint)" class="footer">
      <div v-if="showActions" class="action-bar">
        <button
          v-for="act in ACTIONS"
          :key="act"
          type="button"
          class="btn btn-sm action-pill"
          @click="playAction(act)"
        >
          {{ t(`detail.actions.${act}`) }}
        </button>
      </div>
      <p v-if="hint" class="hint">{{ hint }}</p>
    </div>
  </div>
</template>

<style scoped>
.stage {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  display: grid;
  grid-template-rows: 1fr auto;
  min-height: 360px;
  border-radius: var(--radius-xl);
  border: 1px solid var(--border);
  background: linear-gradient(180deg, var(--bg-soft), var(--surface));
}

.dots {
  position: absolute;
  inset: 0;
  z-index: -2;
  background-image: radial-gradient(var(--dots) 1px, transparent 1.2px);
  background-size: 18px 18px;
  mask-image: radial-gradient(ellipse 75% 65% at 50% 45%, #000 30%, transparent 78%);
}

.glow {
  position: absolute;
  z-index: -1;
  left: 50%;
  top: 44%;
  width: 72%;
  aspect-ratio: 1;
  translate: -50% -50%;
  background: radial-gradient(circle at 45% 45%, var(--glow), transparent 62%),
    radial-gradient(circle at 62% 62%, var(--glow-2), transparent 55%);
  filter: blur(12px);
}

.content {
  display: grid;
  place-items: center;
  padding: 28px 20px 14px;
  min-width: 0;
}

.avatar-el {
  width: min(260px, 66vw);
  aspect-ratio: 1;
  display: block;
}

.placeholder {
  text-align: center;
  color: var(--text-3);
  font-size: 14px;
  max-width: 280px;
}

.footer {
  padding: 0 16px 18px;
  display: grid;
  justify-items: center;
  gap: 10px;
}

.action-bar {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
}

.action-pill {
  border-radius: 999px;
  min-height: 30px;
  padding: 0 12px;
  font-size: 12.5px;
}

.hint {
  font-size: 12.5px;
  color: var(--text-3);
  text-align: center;
}
</style>
