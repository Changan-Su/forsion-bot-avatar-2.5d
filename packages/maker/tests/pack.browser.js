import { createApp } from 'vue';
import { AvatarMaker, AvatarStore } from '../src/index.js';
import '../../core/src/bot-avatar.js';
import { createMaker } from '../../../apps/playground/src/composables/maker.ts';
import { composeFlatLayer } from '../../../apps/playground/src/lib/recolor.ts';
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

async function checkHand(maker) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
    <g id="face"><circle cx="128" cy="128" r="113" fill="#ffeedd"/></g>
    <g id="eyes" fill="#555"><circle cx="93" cy="120" r="10"/><circle cx="163" cy="120" r="10"/></g>
    <g id="palm"><rect x="50" y="168" width="64" height="32" fill="blue"/></g>
    <g id="held-item"><rect x="75" y="67" width="24" height="138" fill="red"/></g>
    <g id="fingers"><rect x="76" y="172" width="22" height="21" fill="lime"/></g>
  </svg>`;
  const { layers } = await AvatarMaker.parseSvgLayers(svg);
  check(layers.map(l => l.role).join() === 'face,eyes,palm,prop,hand', 'SVG grip classification');
  const pack = await AvatarMaker.buildFromSvgLayers(layers, { name: 'grip' });
  const [gx, gy] = pack.rig.hand.grip;
  check(Math.abs(gx - 0.348) < 0.006 && Math.abs(gy - 0.702) < 0.006, 'grip after crop');
  const pixels = (canvas, u, v) => canvas.getContext('2d').getImageData(
    Math.floor(canvas.width * u), Math.floor(canvas.height * v), 1, 1).data;
  const expectStack = (sample) => {
    check(sample(gx - 0.08, gy)[2] > 220 && sample(gx - 0.08, gy)[0] < 30, 'palm hidden');
    check(sample(gx, gy - 0.14)[0] > 220 && sample(gx, gy - 0.14)[1] < 30, 'prop hidden');
    check(sample(gx, gy)[1] > 220 && sample(gx, gy)[0] < 30, 'fingers hidden');
  };
  for (const src of [pack.layers.flat, await composeFlatLayer(pack.layers)]) {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    c.getContext('2d').drawImage(img, 0, 0, 256, 256);
    expectStack((u, v) => pixels(c, u, v));
  }
  pack.rig.zoom = 1;
  pack.rig.hand.follow = 0;
  BotAvatar.define('grip', pack);
  const el = document.createElement('bot-avatar');
  el.style.width = '256px';
  el.rig = 'grip';
  el.pose = '0 0';
  const loaded = () => new Promise(resolve => el.addEventListener('load', resolve, { once: true }));
  const ready = loaded();
  document.body.append(el);
  await ready;
  const p = (u, v) => pixels(el.canvas, (u + pack.rig.overflow) / (1 + 2 * pack.rig.overflow),
    (v + pack.rig.overflow) / (1 + 2 * pack.rig.overflow));
  expectStack(p);
  el.pose = '15 8';
  expectStack(p);
  const readPixels = () => el.ctx.getImageData(0, 0, el.canvas.width, el.canvas.height).data;
  const rest = readPixels();
  check(p(gx, gy - 0.27)[1] < 30, 'missing upright prop');
  const tilt = el.play({ tracks: { propPitch: [[0, 65], [1, 65]] } });
  el.advance(0.25);
  el.applyPose();
  // The ~0.43-high blade projects to ~0.21 at 65 degrees. The handle stays put.
  check(p(gx, gy)[1] > 220 && p(gx, gy - 0.27)[1] > 100 && p(gx, gy - 0.07)[1] < 30, 'prop did not foreshorten');
  el.advance(1);
  await tilt;
  const turn = el.play({ tracks: { propRoll: [[0, 90], [1, 90]] } });
  el.advance(0.25);
  el.applyPose();
  check(p(gx, gy)[1] > 220 && p(gx - 0.2, gy)[1] < 30 && p(gx, gy - 0.14)[1] > 100, 'pivot or roll');
  const fan = el.play('fan');
  await turn;
  el.advance(0.6);
  el.applyPose();
  check(readPixels().some((v, i) => Math.abs(v - rest[i]) > 100) && el.fx.handY > 0, 'fan did not move');
  el.advance(2);
  await fan;
  el.applyPose();
  const after = readPixels();
  const changed = after.reduce((n, v, i) => n + (Math.abs(v - rest[i]) > 4 ? 1 : 0), 0);
  check(!changed && !el.busy(), 'fan did not settle: ' + changed + ' channels ' + JSON.stringify(el.fx));
  expectStack(p);
  const reload = loaded();
  const { palm, prop, hand, ...head } = pack.layers;
  BotAvatar.define('grip', { ...pack, layers: head });
  await reload;
  check(!el.held && p(gx, gy)[0] > 150, 'old hand survived reload');
  el.remove();
  BotAvatar.undefine('grip');
  await roundTrip(maker, pack, 0.45);
  const saved = await download(maker.download);
  for (const key of ['hand', 'palm', 'prop']) check(saved.layers[key] === pack.layers[key], 'lost ' + key);
  check(saved.rig.hand.grip[0] === gx && saved.rig.hand.grip[1] === gy, 'lost grip');

  // A manual grip survives restoring the source, role changes, and temporarily hiding the hand.
  const source = new File([svg], 'grip.svg', { type: 'image/svg+xml' });
  const roles = { palm: 'ignore', 'held-item': 'ignore' };
  maker.openRecord({ id: 'grip', name: 'grip', pack, base: pack.rig, tweaks: { gripX: 0.31, gripY: 0.76 },
    sources: { mode: 'svg', svg: source, roles } });
  const settle = async () => {
    const deadline = performance.now() + 15000;
    while (maker.svgParsing.value || maker.building.value) {
      if (performance.now() > deadline) throw new Error('SVG rebuild timed out');
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  };
  await settle();
  maker.setSvgRole('fingers', 'ignore');
  await settle();
  check(!maker.draft.value.rig.hand, 'hand was not hidden');
  maker.setSvgRole('fingers', 'hand');
  await settle();
  check(maker.draft.value.rig.hand.grip.join() === '0.31,0.76', 'manual grip reset after restoring hand');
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
  await checkHand(maker);
  app.unmount();
  return '3 builders, 8 Playground and Gallery round trips, SVG rebuild, hand layers and grip motion';
}
