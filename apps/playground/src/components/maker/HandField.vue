<script setup lang="ts">
import { computed } from 'vue';
import { UiButton } from '@bot-avatar/ui';
import { useMaker } from '../../composables/maker';
import { hasHand } from '../../lib/actions';
import { t } from '../../i18n';
import fan from '../../assets/folding-fan.svg?raw';

const m = useMaker();
const busy = computed(() => m.handBusy.value || m.building.value);
const sampleUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(fan);
const addFan = () => m.setHand(new File([fan], 'folding-fan.svg', { type: 'image/svg+xml' }));
function onFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) void m.setHand(file);
}
</script>

<template>
  <div class="held">
    <div class="controls">
      <span>{{ t('maker.held.title') }}</span>
      <UiButton id="addFan" size="sm" variant="soft" :disabled="busy" @click="addFan">{{ t('maker.held.fan') }}</UiButton>
      <UiButton label size="sm" icon="upload" :disabled="busy">
        {{ t('maker.held.upload') }}
        <input id="handSvg" type="file" accept=".svg,image/svg+xml" :disabled="busy" hidden @change="onFile" />
      </UiButton>
      <UiButton v-if="hasHand(m.draft.value)" id="removeHand" size="sm" variant="ghost" :disabled="busy"
        @click="m.setHand(null)">{{ t('maker.held.remove') }}</UiButton>
    </div>
    <p class="hint">{{ t('maker.held.hint') }} <a :href="sampleUrl" download="folding-fan.svg">{{ t('maker.held.sample') }}</a></p>
    <p v-if="m.handBusy.value" role="status">{{ t('maker.held.busy') }}</p>
    <p v-if="m.handError.value" role="alert">{{ m.handError.value }}</p>
  </div>
</template>

<style scoped>
.held { display: grid; gap: 10px; padding: 16px 20px; border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface); font-size: 13.5px; }
.controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.controls span { flex: 1 0 6em; color: var(--text-2); }
a { color: var(--brand-text); }
a:hover { text-decoration: underline; }
[role=alert] { color: var(--danger); }
</style>
