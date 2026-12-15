// @vitest-environment vue-client
import { afterEach, expect, it, vi } from 'vitest';
import { h, nextTick, ref, type SetupContext } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { SegmentedControl } from '@bot-avatar/ui';
import { api } from '@/lib/api';
import { t } from '@/i18n';
import DetailView from '@/views/DetailView.vue';
import { Host, renderer } from './renderer';

vi.mock('@/components/AvatarPreview.vue', () => ({ default: () => null }));

// Keep Vue in control of the leaving vnode, but finish the CSS phase manually.
let finishLeave: () => void;
vi.mock('vue', async (importOriginal) => {
  const vue = await importOriginal<typeof import('vue')>();
  function Transition(props: Record<string, unknown>, { slots }: SetupContext) {
    return vue.h(vue.BaseTransition, {
      onAfterLeave: props.onAfterLeave,
      onLeave(_el: Host, done: () => void) { finishLeave = done; },
    }, slots);
  }
  Transition.inheritAttrs = false;
  return { ...vue, Transition };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('navigates only after successful deletion and the end of the confirm leave', async () => {
  vi.stubGlobal('window', { location: { origin: 'https://gallery.example' } });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/a/:id', component: DetailView },
      { path: '/:pathMatch(.*)*', component: {} },
    ],
  });
  await router.push('/a/1');
  const push = vi.spyOn(router, 'push');
  vi.spyOn(api, 'getAvatar').mockResolvedValue({
    id: '1', name: 'Demo', author: { login: 'alice', avatarUrl: null }, tags: ['original'],
    isMine: true, status: 'published', description: '', likeCount: 0, likedByMe: false,
    packSize: 100, createdAt: '2026-01-01', updatedAt: '2026-01-01', thumbUrl: '', packUrl: '',
    isOriginal: true, sourceTag: null, characterTag: null,
  });
  const remove = vi.spyOn(api, 'deleteAvatar').mockResolvedValue(undefined);
  const root = new Host('root');
  const app = renderer.createApp(DetailView).use(router);
  app.mount(root);
  try {
    await nextTick();
    await nextTick();
    const open = () => root.find('button', t('detail.deleteAvatar'))!.props.onClick();
    open();
    await nextTick();
    root.find('button', t('common.cancel'))!.props.onClick();
    await nextTick();
    finishLeave();
    expect(push).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();

    open();
    await nextTick();
    const dialog = root.children[0].children.find(el => el.props.role === 'dialog')!;
    dialog.find('button', t('detail.deleteAvatar'))!.props.onClick();
    await nextTick();
    await nextTick();
    expect(remove).toHaveBeenCalledExactlyOnceWith('1');
    expect(dialog.parent).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    finishLeave();
    expect(dialog.parent).toBeNull();
    expect(push).toHaveBeenCalledExactlyOnceWith('/me');
  } finally {
    app.unmount();
  }
});

it('aligns the indicator in scroll coordinates after options and font metrics change', async () => {
  let resize: () => void;
  const disconnect = vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect = disconnect;
  });
  const options = ref([{ value: 0, label: 'First' }, { value: 1, label: 'Second' }]);
  const root = new Host('root');
  const app = renderer.createApp(() => h(SegmentedControl, { modelValue: 1, options: options.value }));
  app.mount(root);
  try {
    const group = root.find('div')!;
    expect(group.find('button', 'Second')?.props['aria-checked']).toBe(true);
    expect(group.find('span')).toBeUndefined(); // No layout available yet.
    let width = 86;
    const selected = { offsetWidth: width, getBoundingClientRect: () => ({ left: 90.5, width }) };
    Object.assign(group, {
      clientLeft: 1, scrollLeft: 25,
      getBoundingClientRect: () => ({ left: 20 }),
      querySelectorAll: () => [selected], querySelector: () => selected,
    });
    options.value[1].label = '第二项';
    await nextTick();
    await nextTick();
    const indicator = group.find('span')!;
    expect(indicator.props.style['--x']).toBe('94.5px');
    const renderedWidth = () => parseFloat(indicator.props.style.width) * indicator.props.style['--scale'];
    expect(renderedWidth()).toBe(86);
    width = 57;
    resize!();
    await nextTick();
    expect(renderedWidth()).toBe(57);
  } finally {
    app.unmount();
  }
  expect(disconnect).toHaveBeenCalled();
});
