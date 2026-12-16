// Run from the repository root with node --test packages/core/test/lighting.test.mjs
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { launchBrowser } from '../../../tools/headless.mjs';

test('per-avatar lighting in WebGL', async (t) => {
  const core = readFileSync(new URL('../src/bot-avatar.js', import.meta.url), 'utf8');
  const pack = readFileSync(new URL('../../../avatars/nadeshiko.json', import.meta.url), 'utf8');
  const browser = await launchBrowser({ name: 'avatar-lighting' });
  t.after(browser.close);
  const ws = new WebSocket(browser.webSocketDebuggerUrl);
  t.after(() => ws.close());
  await once(ws, 'open');
  const expression = `(${checkLighting})(() => {\n${core}\n}, ${pack})`;
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  const { error, result } = await new Promise((resolve, reject) => {
    ws.addEventListener('message', ({ data }) => {
      const response = JSON.parse(data);
      if (response.id === 1) resolve(response);
    });
    ws.addEventListener('close', () => reject(new Error('Browser disconnected')));
  });
  if (error) throw new Error(error.message);
  const failure = result.exceptionDetails;
  if (failure) throw new Error(failure.exception?.description ?? failure.text);
  t.diagnostic(result.result.value);
});

// Runs in a fresh browser page. Inspect the real uniforms at the point each frame
// is copied, before the shared WebGL context is used for the other avatar.
async function checkLighting(register, sample) {
  function check(ok, message) {
    if (!ok) throw new Error(message);
  }
  const loaded = (el) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('No WebGL load for ' + el.rigName)), 10000);
    el.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
  });
  const frames = new Map();
  const drawImage = CanvasRenderingContext2D.prototype.drawImage;
  let gl;
  CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
    const el = this.canvas.getRootNode().host;
    if (el?.localName === 'bot-avatar') {
      gl = source.getContext('webgl');
      const program = gl.getParameter(gl.CURRENT_PROGRAM);
      const uniform = (name) => gl.getUniform(program, gl.getUniformLocation(program, name));
      frames.set(el, {
        count: (frames.get(el)?.count ?? 0) + 1,
        light: uniform('uLight'), shade: uniform('uShade'), eyes: uniform('uEyeLight'),
      });
    }
    return drawImage.call(this, source, ...args);
  };
  function expect(el, direction, shade) {
    const frame = frames.get(el);
    const near = (a, b) => Math.abs(a - b) < 1e-6;
    const unit = direction.map((n) => n / Math.hypot(...direction));
    check(unit.every((n, i) => near(n, frame.light[i])), `light: expected ${unit}, got ${frame.light}`);
    check(near(shade, frame.shade), `shade: expected ${shade}, got ${frame.shade}`);
    check(near(frame.eyes[0], 0.7) && near(frame.eyes[1], 1.1), 'eye light changed');
  }

  const defaultLight = [-0.23, 0.36, 0.88];
  const custom = [0, 3, 4];
  const { shade, ...base } = sample.rig;
  base.eyes = { ...base.eyes, light: [0.7, 1.1] };
  const makePack = (fields) => ({ ...sample, rig: { ...base, ...fields } });
  const pack = makePack({ light: custom, shade: 1.25 });
  const original = JSON.stringify(pack);
  const url = URL.createObjectURL(new Blob([original], { type: 'application/json' }));
  document.body.innerHTML = `
    <bot-avatar pose="16 -6" pack="${url}"></bot-avatar>
    <bot-avatar pose="16 -6" pack="${url}" light="0, 0, 2" shade="0"></bot-avatar>`;
  const [a, b] = document.querySelectorAll('bot-avatar');
  a.light = [2, 0, 0];
  a.shade = 0.8;
  const ready = Promise.all([loaded(a), loaded(b)]);
  register();
  check(a.light === '2 0 0' && a.shade === '0.8', 'pre-upgrade properties did not reflect');
  check(!a.tex && !b.tex, 'expected pending URL load');
  a.shade = 0.9;
  await ready;
  check(a.config === b.config && a.config === BotAvatar.rigs[url], 'URL rig not shared');
  expect(a, [1, 0, 0], 0.9);
  expect(b, [0, 0, 1], 0);

  // Fixed poses have no animation loop to hide missing or redundant redraws.
  const pixels = (el) => el.canvas.toDataURL();
  const flat = pixels(b);
  const lit = pixels(a);
  const other = frames.get(b);
  const first = frames.get(a).count;
  const loading = a.loading;
  const calls = [];
  for (const [target, key] of [[BotAvatar, 'define'], [gl, 'bufferData'], [gl, 'texImage2D']]) {
    const fn = target[key];
    target[key] = function (...args) {
      calls.push(key);
      return fn.apply(this, args);
    };
  }
  a.light = [-1, 0, 0];
  check(pixels(a) !== lit, 'direction did not change pixels');
  a.shade = 0;
  check(pixels(a) === flat && flat !== lit, 'zero did not disable shading');
  a.shade = 0;
  check(frames.get(a).count === first + 2, 'expected one redraw per change');
  a.removeAttribute('shade');
  expect(a, [-1, 0, 0], 1.25);
  a.light = null;
  expect(a, custom, 1.25);
  check(a.light === null && a.shade === null, 'attributes not removed');
  check(frames.get(b) === other && pixels(b) === flat, 'sibling redrawn');
  check(!calls.length && a.loading === loading, 'lighting reloaded resources: ' + calls);
  check(JSON.stringify(a.config) === JSON.stringify(pack.rig), 'URL rig mutated');

  // Switch both to one in-memory id. Only the second keeps its HTML overrides.
  BotAvatar.define('shared', pack);
  const switched = Promise.all([loaded(a), loaded(b)]);
  for (const el of [a, b]) {
    el.rig = 'shared';
    el.pack = null;
  }
  await switched;
  check(a.config === pack.rig && a.config === b.config, 'registered rig not shared');
  expect(a, custom, 1.25);
  expect(b, [0, 0, 1], 0);
  b.shade = undefined;
  expect(b, [0, 0, 1], 1.25);
  b.removeAttribute('light');
  expect(b, custom, 1.25);
  check(pixels(b) === pixels(a), 'removal did not restore the same image');

  a.light = '1 0 0';
  for (const value of ['', '  ', '1 2', '1 2 3 4', '1,,2', '1,2,', '0 0 0', 'NaN 2 3', [1, Infinity, 3], [1, null, 2, 3]]) {
    a.light = value;
    expect(a, custom, 1.25);
  }
  a.light = [Number.MAX_VALUE, Number.MAX_VALUE, 0];
  expect(a, [1, 1, 0], 1.25);
  a.shade = 0;
  for (const value of ['', ' ', '0.2abc', NaN, Infinity, [1]]) {
    a.shade = value;
    expect(a, [1, 1, 0], 1.25);
  }
  check(JSON.stringify(pack) === original, 'source pack mutated');

  // Keep one override while changing the underlying rig, then clear it.
  a.light = '0 1 0';
  for (const [fields, expected] of [
    [{}, 0], [{ shade: 0 }, 0], [{ shade }, 0.45], [{ shade: -0.2 }, -0.2],
    [{ schemaVersion: '2' }, 0], [{ schemaVersion: 2 }, 0.45],
    [{ schemaVersion: 2, shade: 0 }, 0],
    [{ schemaVersion: 2, shade: NaN, light: [0, 0, 0] }, 0.45],
    [{ light: [1, 2, Infinity], shade: null }, 0],
  ]) {
    const reloaded = Promise.all([loaded(a), loaded(b)]);
    BotAvatar.define('shared', makePack(fields));
    await reloaded;
    expect(a, [0, 1, 0], expected);
    expect(b, defaultLight, expected);
  }
  a.light = null;
  expect(a, defaultLight, 0);
  check(gl.getError() === gl.NO_ERROR, 'WebGL error');
  return navigator.userAgent + ' / ' + gl.getParameter(gl.VERSION);
}
