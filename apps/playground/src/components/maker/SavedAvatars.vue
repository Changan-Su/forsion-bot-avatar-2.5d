<script setup lang="ts">
import type { SavedAvatar } from '@bot-avatar/maker';
import UiButton from '../ui/UiButton.vue';
import UiCard from '../ui/UiCard.vue';
import { saved } from '../../lib/saved';
import { galleryHost, galleryOf, galleryPage } from '../../lib/gallery';
import { downloadBackup } from '../../lib/backup';
import { OLD_HOSTS, moveState, moveStatus, onNewSite, startMove } from '../../lib/move';
import { useMaker } from '../../composables/maker';
import { t } from '../../i18n';

/** The avatars saved in this browser: open one to edit it, publish it to the gallery, delete it,
 *  import a .json (a pack or a backup), back them all up, or bring them over from the old domain.
 *  Avatars imported from the gallery have no source pictures, so they get Download instead of Edit. */
const m = useMaker();
function onImport(e: Event) {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  if (f) m.importFile(f);
  input.value = '';
}
/** An imported pack has no source pictures: it can't be split again, only shown and exported. */
function download(rec: SavedAvatar) {
  const blob = new Blob([JSON.stringify({ ...rec.pack, name: rec.name })], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(blob),
    download: (rec.name || 'my-avatar').replace(/[\\/:*?"<>|\s]+/g, '-') + '.json',
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
</script>

<template>
  <UiCard tag="section" class="saved">
    <header>
      <h2>{{ t('maker.saved.title') }}</h2>
      <div class="tools">
        <UiButton v-if="saved.length" size="sm" variant="ghost" icon="download" @click="downloadBackup(saved)">
          {{ t('maker.saved.backup') }}
        </UiButton>
        <UiButton label size="sm" icon="upload">
          {{ t('maker.saved.import') }}<input id="importJson" type="file" accept=".json,application/json" hidden @change="onImport" />
        </UiButton>
      </div>
    </header>
    <ul id="savedList">
      <li v-if="!saved.length" class="empty">
        {{ t('maker.saved.empty') }}
        <button v-if="onNewSite && moveState !== 'done' && moveStatus.kind !== 'busy'" type="button" class="link" @click="startMove">
          {{ t('move.fromOld', { old: OLD_HOSTS }) }}
        </button>
      </li>
      <template v-for="rec in saved" :key="rec.id">
        <li data-bot-zone :data-gallery="galleryOf(rec) ? '' : undefined">
          <BotAvatar :pack="rec.pack" />
          <span class="nm">
            <span class="name">{{ rec.name }}</span>
            <a
              v-if="galleryOf(rec)" class="from" :href="galleryPage(galleryOf(rec)!)" target="_blank" rel="noopener"
              :title="t('gallery.viewOnGallery')"
            >{{ t('gallery.fromGallery') }}</a>
            <small>{{ new Date(rec.created).toLocaleDateString() }}</small>
          </span>
          <span class="btns">
            <template v-if="galleryOf(rec)">
              <UiButton size="sm" variant="soft" icon="download" :title="t('gallery.noEdit')" @click="download(rec)">{{ t('gallery.download') }}</UiButton>
            </template>
            <template v-else>
              <UiButton size="sm" variant="ghost" icon="external" :title="t('gallery.publishHint', { host: galleryHost() })" @click="m.publish(rec)">
                {{ t('gallery.publish') }}
              </UiButton>
              <UiButton size="sm" variant="soft" icon="pencil" @click="m.openRecord(rec)">{{ t('maker.saved.edit') }}</UiButton>
            </template>
            <UiButton size="sm" variant="danger" icon="trash" @click="m.remove(rec)">{{ t('maker.saved.remove') }}</UiButton>
          </span>
        </li>
        <li
          v-if="m.publishState.value?.from === rec.id && m.publishText.value" class="pub" role="status"
          :class="{ error: !['sent', 'busy'].includes(m.publishState.value.result) }"
        >{{ m.publishText.value }}</li>
      </template>
    </ul>
  </UiCard>
</template>

<style scoped>
header { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
.tools { display: flex; gap: 6px; }
h2 { font-size: 16px; font-weight: 700; }
ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 8px 10px; border-radius: var(--radius); }
li:not(.empty):hover { background: var(--surface-2); }
li :deep(bot-avatar) { width: 40px; flex: none; }
.nm { flex: 1 1 140px; min-width: 0; display: flex; align-items: baseline; gap: 8px; white-space: nowrap; font-weight: 600; }
.nm .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.nm small { color: var(--text-3); font-weight: 400; }
.from { flex: none; padding: 1px 7px; border-radius: 999px; background: var(--brand-soft); color: var(--brand-text); font-size: 11.5px; font-weight: 600; text-decoration: none; }
.from:hover { text-decoration: underline; }
/* the buttons stay on the row while they fit, then wrap below the name as one group */
.btns { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; margin-left: auto; }
li.pub { display: block; padding: 0 10px 8px 62px; font-size: 13px; color: var(--success); }
li.pub:hover { background: none; }
li.pub.error { color: var(--danger); }
.empty { color: var(--text-3); font-size: 13.5px; padding: 6px 0; display: block; }
.link { display: block; margin-top: 6px; padding: 0; border: 0; background: none; color: var(--brand-text); font: inherit; font-weight: 600; cursor: pointer; }
.link:hover { text-decoration: underline; }
@media (max-width: 520px) {
  .nm { flex-basis: calc(100% - 52px); }
  .btns { width: 100%; padding-left: 52px; justify-content: flex-start; }
  li.pub { padding-left: 10px; }
}
@media (max-width: 420px) {
  li :deep(.btn) { padding: 0 8px; }
}
</style>
