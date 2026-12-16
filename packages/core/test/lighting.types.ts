// pnpm --filter playground exec tsc --noEmit --strict --module esnext --moduleResolution bundler ../../packages/core/test/lighting.types.ts
import type { AvatarLight, AvatarPack } from '@bot-avatar/core';

const avatar = document.createElement('bot-avatar');
const direction: AvatarLight = [1, 0, 2] as const;
avatar.light = direction;
avatar.shade = 0;
const light: string | null = avatar.light;
const shade: string | null = avatar.shade;
avatar.light = light;
avatar.shade = shade;
avatar.light = '0 0 1';
avatar.shade = '0.5';
avatar.light = null;
avatar.shade = undefined;

// @ts-expect-error A direction needs all three components.
avatar.light = [1, 2];
// @ts-expect-error Only light takes a vector.
avatar.shade = direction;

const pack: AvatarPack = {
  format: 'bot-avatar-pack', version: 1,
  rig: { schemaVersion: 2, light: direction, shade: 0 },
  layers: { face: 'face.png' },
};
window.BotAvatar.define('test', pack);
const legacyRig = { light: [0, 3, 4], shade: 1.25 };
window.BotAvatar.define('legacy', { ...pack, rig: legacyRig });
