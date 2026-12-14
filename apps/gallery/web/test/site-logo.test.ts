// @vitest-environment vue-client
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, nextTick, type Component } from 'vue';
import { Host, renderer } from './renderer';

const textures = { face: 'face', eyes: 'eyes', hair: 'hair', back: 'back', flat: 'flat' };
const core = vi.fn(() => ({}));
const rin = vi.fn(() => {
  Object.assign(window, { RIN_FRONT: textures });
  return {};
});
const idle = vi.fn((_callback: () => Promise<void>) => 1);
const cancelIdle = vi.fn();
let logo: Component;
const cleanups = new Set<() => void>();

function mount() {
  const root = new Host('root');
  const app = renderer.createApp(logo);
  app.component('RouterLink', (_, { slots }) => h('a', slots.default?.()));
  app.mount(root);
  const unmount = () => {
    app.unmount();
    cleanups.delete(unmount);
  };
  cleanups.add(unmount);
  return { root, unmount };
}

function expectStatic(root: Host) {
  expect(root.find('img')?.props).toMatchObject({
    src: expect.stringContaining('rin-logo.webp'), width: '30', height: '30', alt: '',
  });
  expect(root.find('bot-avatar')).toBeUndefined();
}

beforeEach(async () => {
  vi.resetModules();
  vi.doMock('@bot-avatar/core', core);
  vi.doMock('@bot-avatar/core/rin', rin);
  vi.stubGlobal('document', { readyState: 'complete', documentElement: {} });
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    customElements: {}, ResizeObserver: class {}, WebGLRenderingContext: class {},
    matchMedia: () => ({ matches: false }),
    requestIdleCallback: idle, cancelIdleCallback: cancelIdle,
  }));
  logo = (await import('@/components/SiteLogo.vue')).default;
});

afterEach(() => {
  cleanups.forEach(unmount => unmount());
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('SiteLogo', () => {
  it('waits for window load and idle, shares imports and swaps each logo only on its first frame', async () => {
    vi.stubGlobal('document', { readyState: 'interactive' });
    const header = mount().root;
    const footer = mount().root;
    expectStatic(header);
    expectStatic(footer);
    expect(idle).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('load'));
    expect(idle).toHaveBeenCalledTimes(2);
    expect(core).not.toHaveBeenCalled();
    expect(rin).not.toHaveBeenCalled();

    await Promise.all(idle.mock.calls.map(([activate]) => activate()));
    expect(core).toHaveBeenCalledOnce();
    expect(rin).toHaveBeenCalledOnce();
    for (const root of [header, footer]) {
      expect(root.find('img')).toBeDefined();
      expect(root.find('bot-avatar')?.props).toMatchObject({
        rig: 'rin', track: 'page', blink: 'off', src: 'face', eyes: 'eyes',
        hair: 'hair', back: 'back', fallback: 'flat',
      });
    }
    header.find('bot-avatar')!.props.onLoad();
    await nextTick();
    expect(header.find('img')).toBeUndefined();
    expect(header.find('bot-avatar')).toBeDefined();
    expect(footer.find('img')).toBeDefined();
    footer.find('bot-avatar')!.props.onLoad();
    await nextTick();
    expect(footer.find('img')).toBeUndefined();
  });

  it('reuses the runtime imported by the preview before idle', async () => {
    const { root } = mount();
    await import('@/components/AvatarPreview.vue');
    expect(core).toHaveBeenCalledOnce();
    expect(rin).not.toHaveBeenCalled();
    expectStatic(root);
    await idle.mock.calls[0][0]();
    expect(root.find('bot-avatar')).toBeDefined();
    expect(core).toHaveBeenCalledOnce();
  });

  it('keeps the image without imports for reduced motion or missing browser APIs', () => {
    window.matchMedia = () => ({ matches: true } as MediaQueryList);
    expectStatic(mount().root);
    vi.stubGlobal('window', undefined);
    expectStatic(mount().root);
    expect(idle).not.toHaveBeenCalled();
    expect(core).not.toHaveBeenCalled();
    expect(rin).not.toHaveBeenCalled();
  });

  it('uses a timer without requestIdleCallback and cancels it on unmount', async () => {
    const timer = vi.fn((_callback: () => Promise<void>) => 42);
    const clear = vi.fn();
    Object.assign(window, { requestIdleCallback: undefined, setTimeout: timer, clearTimeout: clear });
    mount().unmount();
    expect(clear).toHaveBeenCalledWith(42);
    const { root } = mount();
    expectStatic(root);
    await timer.mock.calls[1][0]();
    expect(root.find('bot-avatar')).toBeDefined();
  });

  it('returns to the static image if motion is reduced after the first frame', async () => {
    const media = Object.assign(new EventTarget(), { matches: false });
    window.matchMedia = () => media as MediaQueryList;
    const { root } = mount();
    await idle.mock.calls[0][0]();
    root.find('bot-avatar')!.props.onLoad();
    await nextTick();
    media.matches = true;
    media.dispatchEvent(new Event('change'));
    await nextTick();
    expectStatic(root);
  });

  it.each([core, rin])('keeps the image if import fails (%#)', async (module) => {
    module.mockImplementationOnce(() => { throw new Error('offline'); });
    const { root } = mount();
    await idle.mock.calls[0][0]();
    expectStatic(root);
  });

  it('removes the load listener and ignores idle work queued before unmount', async () => {
    vi.stubGlobal('document', { readyState: 'loading' });
    mount().unmount();
    window.dispatchEvent(new Event('load'));
    expect(idle).not.toHaveBeenCalled();
    vi.stubGlobal('document', { readyState: 'complete' });
    mount().unmount();
    expect(cancelIdle).toHaveBeenCalledWith(1);
    await idle.mock.calls[0][0]();
    expect(core).not.toHaveBeenCalled();
    expect(rin).not.toHaveBeenCalled();
  });

  it('discards imports that finish after unmount', async () => {
    const { root, unmount } = mount();
    const mark = root.find('span')!;
    const loading = idle.mock.calls[0][0]();
    unmount();
    await loading;
    expect(rin).toHaveBeenCalledOnce();
    expectStatic(mark);
  });
});
