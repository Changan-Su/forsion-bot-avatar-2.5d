<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { AvatarPack } from '@bot-avatar/core';
import { BotAvatar } from '@bot-avatar/vue';
import SectionHeading from '../components/ui/SectionHeading.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiCard from '../components/ui/UiCard.vue';
import AvatarStage from '../components/avatar/AvatarStage.vue';
import ActionBar from '../components/avatar/ActionBar.vue';
import {
  GALLERY_ORIGINS, checkPackUrl, fetchPack, findImported, galleryHost, galleryPage, saveImported,
  type GallerySource, type SavedRecord,
} from '../lib/gallery';
import { newId, refreshSaved } from '../lib/saved';
import { t, type MsgKey } from '../i18n';

/** #/import?pack=<URL of a pack on the gallery>: preview it, and save it to this browser on a click. */
const route = useRoute();

type State =
  | { kind: 'loading'; host: string }
  | { kind: 'error'; key: MsgKey; params?: Record<string, string>; retry?: boolean }
  | { kind: 'ready' }
  | { kind: 'saved'; id: string; name: string };
const state = shallowRef<State>({ kind: 'loading', host: '' });
const pack = shallowRef<AvatarPack | null>(null);
const source = shallowRef<Omit<GallerySource, 'imported'> | null>(null);
/** A record imported from the same gallery avatar before. */
const existing = shallowRef<SavedRecord | null>(null);
const saveError = ref('');
const saving = ref(false);
const big = ref<InstanceType<typeof BotAvatar> | null>(null);

const name = computed(() => pack.value?.name?.trim() || t('maker.preview.newName'));
const sourcePage = computed(() => (source.value ? galleryPage({ ...source.value, imported: '' }) : ''));

let seq = 0;
async function load() {
  const my = ++seq;
  pack.value = null;
  existing.value = null;
  saveError.value = '';
  const raw = route.query.pack;
  const check = checkPackUrl(Array.isArray(raw) ? raw[0] : raw);
  if (!check.ok) {
    state.value = {
      kind: 'error',
      key: `importPage.errors.${check.reason}`,
      params: { origin: check.origin ?? '', allowed: GALLERY_ORIGINS.map((o) => galleryHost(o)).join(' / ') },
    };
    return;
  }
  source.value = check.source;
  state.value = { kind: 'loading', host: check.url.host };
  const r = await fetchPack(check.url);
  if (my !== seq) return;
  if (!r.ok) {
    state.value = { kind: 'error', key: `importPage.errors.${r.reason}`, params: { msg: 'msg' in r ? r.msg : '', layer: 'layer' in r ? r.layer ?? '' : '' }, retry: r.reason === 'fetch' };
    return;
  }
  pack.value = r.pack;
  try {
    existing.value = await findImported(check.source);
  } catch {
    existing.value = null; // storage blocked: saving will say so
  }
  if (my === seq) state.value = { kind: 'ready' };
}
watch(() => route.query.pack, load, { immediate: true });

async function save(replace: boolean) {
  if (!pack.value || !source.value || saving.value) return;
  saving.value = true;
  saveError.value = '';
  try {
    const rec = await saveImported(pack.value, name.value, source.value, newId(), replace ? existing.value : null);
    await refreshSaved();
    state.value = { kind: 'saved', id: rec.id, name: rec.name };
  } catch (err) {
    saveError.value = t('importPage.saveFailed', { msg: (err as Error).message || String(err) });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="container page">
    <SectionHeading tag="h1" :eyebrow="t('importPage.eyebrow')" :title="t('importPage.title')" :lead="t('importPage.lead')" />

    <div class="layout">
      <AvatarStage class="stage">
        <BotAvatar v-if="pack" id="importAvatar" ref="big" :pack="pack" track="page" />
        <div v-else-if="state.kind === 'loading'" class="spinner" aria-hidden="true" />
        <div v-else class="none" aria-hidden="true">?</div>
        <template v-if="pack" #footer>
          <ActionBar :target="big" center />
        </template>
      </AvatarStage>

      <UiCard class="info" pad="lg">
        <p v-if="state.kind === 'loading'" id="importStatus" class="status" role="status">{{ t('importPage.loading', { host: state.host }) }}</p>

        <template v-else-if="state.kind === 'error'">
          <p id="importStatus" class="status error" role="alert">{{ t(state.key, state.params) }}</p>
          <div class="actions">
            <UiButton v-if="state.retry" variant="primary" @click="load">{{ t('importPage.retry') }}</UiButton>
            <UiButton to="/" variant="ghost" icon="arrow-right">{{ t('importPage.back') }}</UiButton>
          </div>
        </template>

        <template v-else>
          <h2 id="importName">{{ state.kind === 'saved' ? state.name : name }}</h2>
          <dl>
            <dt>{{ t('importPage.source') }}</dt>
            <dd><a id="importSource" :href="sourcePage" target="_blank" rel="noopener">{{ source?.origin && galleryHost(source.origin) }}<template v-if="source?.id"> · {{ source.id }}</template></a></dd>
          </dl>

          <template v-if="state.kind === 'saved'">
            <p id="importStatus" class="status ok" role="status">{{ t('importPage.saved', { name: state.name }) }}</p>
            <div class="actions">
              <UiButton id="toHome" :to="{ path: '/', query: { avatar: state.id }, hash: '#playground' }" variant="primary" icon-right="arrow-right">
                {{ t('importPage.toHome') }}
              </UiButton>
              <UiButton to="/maker" variant="ghost">{{ t('importPage.toMaker') }}</UiButton>
            </div>
          </template>

          <template v-else-if="existing">
            <p id="importStatus" class="status warn" role="status">{{ t('importPage.exists', { name: existing.name }) }}</p>
            <div class="actions">
              <UiButton id="importReplace" variant="primary" icon="check" :disabled="saving" @click="save(true)">{{ t('importPage.replace') }}</UiButton>
              <UiButton id="importCopy" :disabled="saving" @click="save(false)">{{ t('importPage.saveCopy') }}</UiButton>
            </div>
          </template>

          <div v-else class="actions">
            <UiButton id="importSave" variant="primary" icon="check" :disabled="saving" @click="save(false)">{{ t('importPage.save') }}</UiButton>
          </div>

          <p v-if="saveError" class="status error" role="alert">{{ saveError }}</p>
        </template>
      </UiCard>
    </div>
  </div>
</template>

<style scoped>
.page { padding-top: 48px; padding-bottom: 64px; }
.layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 24px; margin-top: 36px; align-items: stretch; }
.stage :deep(bot-avatar) { width: min(240px, 60vw); }
.info { display: grid; gap: 18px; align-content: start; }
h2 { font-size: 22px; font-weight: 700; overflow-wrap: anywhere; }
dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 6px 14px; margin: 0; font-size: 14px; }
dt { color: var(--text-3); }
dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
dd a { color: var(--brand-text); font-weight: 600; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; }
.status { font-size: 14px; color: var(--text-2); line-height: 1.6; }
.status.ok { color: var(--success); }
.status.warn { color: color-mix(in srgb, var(--accent) 60%, var(--text)); }
.status.error { color: var(--danger); }
.spinner {
  width: 36px; height: 36px; border-radius: 50%; border: 3px solid var(--border); border-top-color: var(--brand);
  animation: spin 0.8s linear infinite;
}
.none { font-size: 48px; font-weight: 700; color: var(--text-3); }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 900px) {
  .page { padding-top: 32px; }
  .layout { grid-template-columns: minmax(0, 1fr); }
}
</style>
