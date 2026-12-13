<script setup lang="ts">
import { computed } from 'vue';
import { Icon, UiButton } from '@bot-avatar/ui';
import { OLD_HOSTS, OLD_ORIGINS, migrateUrl, dismissMove, moveState, moveStatus, onNewSite, startMove } from '../../lib/move';
import { t } from '../../i18n';

/** "We moved": offers to bring over the avatars saved on the old domains (see lib/move.ts). */
const s = moveStatus;
const shown = computed(() => onNewSite && (s.value.kind !== 'idle' || moveState.value === 'pending'));
const hostOf = (o: string) => new URL(o).host;
</script>

<template>
  <div v-if="shown" class="move" role="status">
    <div class="inner">
      <p v-if="s.kind === 'idle'">{{ t('move.notice', { old: OLD_HOSTS }) }}</p>
      <p v-else-if="s.kind === 'busy'">{{ t('move.busy', { host: s.host }) }}</p>
      <p v-else-if="s.kind === 'ok'">
        {{ !s.added && !s.skipped ? t('move.none') : t(s.skipped ? 'move.doneSkipped' : 'move.done', { added: s.added, skipped: s.skipped }) }}
      </p>
      <p v-else>
        {{ t(s.key, { msg: s.msg ?? '' }) }}
        <template v-if="s.added">{{ t('move.partial', { added: s.added }) }}</template>
        {{ t('move.manual') }}
        <template v-for="(o, i) in OLD_ORIGINS" :key="o">{{ i ? ' · ' : '' }}<a :href="migrateUrl(o)" target="_blank" rel="noopener">{{ hostOf(o) }}</a></template>
      </p>
      <UiButton v-if="s.kind === 'idle' || s.kind === 'error'" size="sm" variant="primary" @click="startMove">
        {{ s.kind === 'error' ? t('move.retry') : t('move.bring') }}
      </UiButton>
      <button v-if="s.kind !== 'busy'" type="button" class="x" :aria-label="t('move.close')" @click="dismissMove">
        <Icon name="x" :size="15" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.move { background: var(--brand-soft); border-bottom: 1px solid var(--brand-line); color: var(--text); font-size: 13.5px; }
.inner { max-width: var(--page-w); margin: 0 auto; padding: 8px var(--gutter); display: flex; align-items: center; gap: 12px; }
p { flex: 1; margin: 0; }
a { color: var(--brand-text); font-weight: 600; white-space: nowrap; }
.x { display: grid; place-items: center; width: 28px; height: 28px; border: 0; border-radius: var(--radius-sm); background: none; color: var(--text-2); cursor: pointer; }
.x:hover { background: var(--surface-2); color: var(--text); }
</style>
