<script setup lang="ts">
import MakerStep from './MakerStep.vue';
import { CodeBlock, UiButton } from '@bot-avatar/ui';
import { useMaker } from '../../composables/maker';
import { galleryHost } from '../../lib/gallery';
import { t } from '../../i18n';

const m = useMaker();
</script>

<template>
  <MakerStep id="saveCard" :n="4" :title="t('maker.step4.title')">
    <div class="actions">
      <input id="name" v-model="m.name.value" type="text" :placeholder="t('maker.step4.name')" maxlength="40" />
      <UiButton id="save" :disabled="m.handBusy.value" variant="primary" icon="check" @click="m.save">{{ t('maker.step4.save') }}</UiButton>
      <UiButton id="download" :disabled="m.handBusy.value" icon="download" @click="m.download">{{ t('maker.step4.download') }}</UiButton>
      <UiButton
        id="publish" :disabled="m.handBusy.value" variant="ghost" icon="external" :title="t('gallery.publishHint', { host: galleryHost() })"
        @click="m.publish()"
      >{{ t('gallery.publish') }}</UiButton>
    </div>
    <p v-if="m.saveStatusText.value" id="saveStatus" class="status" :class="{ error: m.saveStatus.value.error }" role="status">{{ m.saveStatusText.value }}</p>
    <p
      v-if="m.publishState.value?.from === 'current' && m.publishText.value" id="publishStatus" class="status"
      :class="{ error: !['sent', 'busy'].includes(m.publishState.value.result), busy: m.publishState.value.result === 'busy' }" role="status"
    >{{ m.publishText.value }}</p>
    <details class="embed">
      <summary>{{ t('maker.step4.embed') }}</summary>
      <p class="hint" v-html="t('maker.step4.embedHint')" />
      <CodeBlock id="embedCode" :code="m.embedCode.value" lang="html" :copy-label="t('common.copy')" />
    </details>
  </MakerStep>
</template>

<style scoped>
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
#name { width: 220px; height: 36px; }
.status { font-size: 13.5px; color: var(--success) !important; }
.status.error { color: var(--danger) !important; }
.status.busy { color: var(--text-2) !important; }
.embed summary { color: var(--text-2); font-size: 13.5px; cursor: pointer; width: max-content; }
.embed summary:hover { color: var(--text); }
.embed[open] { display: grid; gap: 10px; }
@media (max-width: 520px) { #name { width: 100%; } }
</style>
