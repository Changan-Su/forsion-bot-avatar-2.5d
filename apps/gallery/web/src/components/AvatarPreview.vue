<script setup lang="ts">
import '@bot-avatar/core';
import type { AvatarAction, AvatarPack as CoreAvatarPack, BotAvatarElement } from '@bot-avatar/core';
import { ActionBar, AvatarStage, type ActionBarItem } from '@bot-avatar/ui';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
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

const actionItems = computed<ActionBarItem<AvatarAction>[]>(() =>
  ACTIONS.map((value) => ({
    value,
    label: t(`detail.actions.${value}`),
  })),
);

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
</script>

<template>
  <AvatarStage>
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

    <template v-if="(rigId || packUrl) && (showActions || hint)" #footer>
      <ActionBar v-if="showActions" :target="avatarEl" :actions="actionItems" center />
      <p v-if="hint" class="hint">{{ hint }}</p>
    </template>
  </AvatarStage>
</template>

<style scoped>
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

.hint {
  font-size: 13px;
  color: var(--text-3);
  text-align: center;
}
</style>
