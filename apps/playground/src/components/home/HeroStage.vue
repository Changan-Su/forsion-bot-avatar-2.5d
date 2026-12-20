<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { AvatarAction } from '@bot-avatar/core';
import { BotAvatar } from '@bot-avatar/vue';
import AvatarStage from '@bot-avatar/ui/components/AvatarStage.vue';
import { hasHand } from '../../lib/actions';
import { t } from '../../i18n';

const props = defineProps<{ avatar: Record<string, unknown> }>();
const big = ref<InstanceType<typeof BotAvatar> | null>(null);
const held = computed(() => hasHand(props.avatar.pack) || !!(props.avatar.prop || props.avatar.hand || props.avatar.palm));
const cycle = computed<AvatarAction[]>(() => held.value
  ? ['fan', 'nod', 'happy', 'shake', 'blink', 'angry']
  : ['nod', 'happy', 'shake', 'blink', 'angry']);
let next = 0;
watch(() => props.avatar, () => { next = 0; });
const poke = () => big.value?.play(cycle.value[next++ % cycle.value.length]);
</script>

<template>
  <div class="visual">
    <AvatarStage tall>
      <button type="button" class="poke" :aria-label="t('common.actions')" @click="poke">
        <BotAvatar ref="big" v-bind="avatar" track="page" />
      </button>
      <template #footer>
        <p class="hint">{{ t(held ? 'home.hero.handHint' : 'home.hero.hint') }}</p>
      </template>
    </AvatarStage>
  </div>
</template>

<style scoped>
.visual { min-width: 0; }
.poke { border: 0; padding: 0; background: none; cursor: pointer; border-radius: 50%; }
.poke :deep(bot-avatar) { width: min(270px, 58vw); }
.hint { color: var(--text-3); font-size: 13px; text-align: center; }
</style>
