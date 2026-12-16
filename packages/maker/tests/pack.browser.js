import { createApp } from 'vue';
import { AvatarMaker, AvatarStore } from '../src/index.js';
import '../../core/src/bot-avatar.js';
import { createMaker } from '../../../apps/playground/src/composables/maker.ts';
import { downloadBackup } from '../../../apps/playground/src/lib/backup.ts';
import { checkPack as checkImport } from '../../../apps/playground/src/lib/gallery.ts';
import { checkPack } from '../../../apps/gallery/src/shared/validate.ts';

function check(ok, message) {
  if (!ok) throw new Error(message);
}

// Compare field presence too. A missing shade and an explicit zero have
// different meanings on a marked rig.
function checkRig(rig, expected, stage) {
  for (const key of ['schemaVersion', 'shade', 'light']) {
    check(Object.hasOwn(rig, key) === Object.hasOwn(expected, key) &&
      JSON.stringify(rig[key]) === JSON.stringify(expected[key]), stage + ': ' + key);
  }
  check(JSON.stringify(rig.eyes?.light) === JSON.stringify(expected.eyes?.light), stage + ': eyes.light');
}

async function download(action) {
  const click = HTMLAnchorElement.prototype.click;
  let file;
  HTMLAnchorElement.prototype.click = function () { file = fetch(this.href).then(r => r.json()); };
  try {
    await action();
  } finally {
    HTMLAnchorElement.prototype.click = click;
  }
  check(file, 'missing download');
  return file;
}

async function roundTrip(maker, input, strength) {
  const file = (data) => new File([JSON.stringify(data)], 'avatar.json');
  const expected = input.rig;
  await maker.importFile(file(input));
  const direct = await download(maker.download);
  check(direct.version === 1, 'direct export version');
  checkRig(direct.rig, expected, 'direct export');
  maker.tweaks.zoom = 1.08;
  const draft = maker.draft.value;
  const beforeLighting = JSON.stringify(draft);
  checkRig(draft.rig, expected, 'import');
  BotAvatar.define('preview', draft);
  const el = document.createElement('bot-avatar');
  el.rig = 'preview';
  el.pose = '16 -6';
  const loaded = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('preview did not load')), 10000);
    el.onload = () => { clearTimeout(timer); resolve(); };
  });
  document.body.append(el);
  await loaded;
  const pixels = el.canvas.toDataURL();
  el.shade = strength;
  check(el.canvas.toDataURL() === pixels, 'inherited shade differs from explicit shade');
  el.light = [5, 3, 1];
  el.shade = 0.9375;
  check(el.canvas.toDataURL() !== pixels, 'preview override had no effect');
  checkRig(draft.rig, expected, 'preview');
  await maker.save();
  const id = maker.current.value.id;
  const saved = await AvatarStore.get(id);
  checkRig(saved.base, expected, 'saved base');
  checkRig(saved.pack.rig, expected, 'saved pack');
  check(JSON.stringify(saved.pack) === beforeLighting, 'preview changed the saved pack');
  check(!('light' in saved.tweaks || 'shade' in saved.tweaks), 'lighting saved in tweaks');
  const backup = await download(() => downloadBackup([saved]));
  checkRig(backup.avatars[0].pack.rig, expected, 'backup');
  check(JSON.stringify(backup.avatars[0]) === JSON.stringify(saved), 'backup changed the saved record');
  await AvatarStore.remove(id);
  await maker.importFile(file(backup));
  const restored = await AvatarStore.get(id);
  checkRig(restored.base, expected, 'restored base');
  maker.openRecord(restored);
  const pack = await download(maker.download);
  checkRig(pack.rig, expected, 'export');
  check(pack.rig.zoom === 1.08 && checkImport(pack).ok, 'exported pack');
  const result = checkPack(pack);
  check(result.ok, result.message);
  checkRig(JSON.parse(result.value.json).rig, expected, 'Gallery');
  el.remove();
  BotAvatar.undefine('preview');
}

export async function run() {
  const classic = await AvatarMaker.build('/assets/generated/front.jpg', '/assets/generated/front_nobangs.jpg');
  const layers = await AvatarMaker.buildLayers({
    flat: '/assets/rin_front.png', face: '/assets/rin_front_face.png', eyes: '/assets/rin_front_eyes.png',
    back: '/assets/rin_front_back.png', hair: '/assets/rin_front_hair.png',
  });
  const svg = new File([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
    <g id="face"><ellipse cx="128" cy="128" rx="90" ry="96" fill="#ffeedd"/></g>
    <g id="eyes" fill="#6699dd"><ellipse cx="88" cy="144" rx="12" ry="20"/><ellipse cx="168" cy="144" rx="12" ry="20"/></g>
  </svg>`], 'eyes.svg', { type: 'image/svg+xml' });
  const { layers: items } = await AvatarMaker.parseSvgLayers(svg);
  const vector = await AvatarMaker.buildFromSvgLayers(items, { name: 'eyes' });
  for (const [name, pack] of Object.entries({ classic, layers, vector })) {
    check(pack.version === 1 && pack.rig.schemaVersion === 2, name + ' format');
    check(!('light' in pack.rig || 'shade' in pack.rig), name + ' lighting');
    const result = checkPack(pack);
    check(result.ok, name + ' ' + result.message);
    check(JSON.parse(result.value.json).rig.schemaVersion === 2, name + ' Gallery marker');
  }
  check(vector.rig.eyes.light > 0 && vector.rig.eyes.light < 1, 'expected eye color correction');
  let maker;
  const app = createApp({ setup() { maker = createMaker(); return () => null; } });
  app.mount(document.createElement('div'));
  window.alert = () => {}; // Backup import shows a summary dialog.
  const { schemaVersion, ...legacy } = vector.rig;
  for (const [fields, strength] of [
    [{}, 0], [{ shade: 0 }, 0], [{ shade: 0.45 }, 0.45],
    [{ light: [0, 3, 4] }, 0], [{ light: [0, 3, 4], shade: 0.72 }, 0.72],
    [{ schemaVersion }, 0.45], [{ schemaVersion, shade: 0 }, 0],
  ]) {
    await roundTrip(maker, { ...vector, rig: { ...legacy, ...fields } }, strength);
  }

  // Reopening an old saved avatar keeps its lighting until a fresh split.
  const base = { ...legacy, shade: 0.2, light: [0, 0, 1] };
  maker.openRecord({ id: 'old', name: 'old', base, pack: { ...vector, rig: base } });
  await maker.setSvg(svg, undefined, false);
  checkRig(maker.draft.value.rig, base, 'before rebuilding');
  await maker.build();
  checkRig(maker.current.value.base, vector.rig, 'rebuilt base');
  checkRig(maker.draft.value.rig, vector.rig, 'rebuilt draft');
  app.unmount();
  return '3 builders, 7 Playground and Gallery round trips, SVG rebuild';
}
