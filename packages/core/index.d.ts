// Types for the <bot-avatar> element and avatar packs.
//   import '@bot-avatar/core'      → registers <bot-avatar> (browser only; a no-op in Node)
//   import '@bot-avatar/vue'       → <BotAvatar> for Vue 3
//   import '@bot-avatar/react'     → <BotAvatar> for React 18 / 19

/** Nonzero light direction in model space (+x right, +y up, +z toward the viewer). */
export type AvatarLight = readonly [number, number, number];

/** A rig: head shape, bumps, side locks, eye range… (see docs/en/rig.md). */
export type AvatarRig = Record<string, unknown> & {
  /** Schema 2 defaults to 0.45 turn shading. Older rigs default to 0. */
  schemaVersion?: number;
  /** Grip and offset in texture units (+x right, +y down). Scale about the grip. Follow ranges from 0 to 1. */
  hand?: { grip?: readonly number[]; offset?: readonly number[]; scale?: number; follow?: number };
  /** JSON arrays are inferred as number[]. Core checks for a nonzero triple at draw time. */
  light?: readonly number[];
  shade?: number;
};

/** One avatar in one JSON file, made by the playground's maker / @bot-avatar/maker. */
export interface AvatarPack {
  format: 'bot-avatar-pack';
  version: number;
  name?: string;
  created?: string;
  rig: AvatarRig;
  /** Image URLs (usually WebP data URLs). */
  layers: { face: string; back?: string; hair?: string; eyes?: string; palm?: string; prop?: string; hand?: string; flat?: string };
  meta?: {
    skin?: [number, number, number];
    dark?: [number, number, number];
    skinTolerance?: number;
    notes?: string[];
    [key: string]: unknown;
  };
}

export type AvatarTrack = 'hover' | 'page';

/** Held expressions (the built-in ones; more can be added to BotAvatar.expressions). */
export type AvatarExpression = 'neutral' | 'happy' | 'angry';

/** Built-in actions for el.play() (more can be added to BotAvatar.clips). */
export type AvatarAction = 'blink' | 'fan' | 'nod' | 'shake' | 'happy' | 'angry';

/**
 * What a clip animates. Eyes (absolute): lid 1 open → 0 closed, bend 0 → 1 (closed line → ^),
 * cut 0 → 1 (angry slant). Head (added to the pointer-following pose): yaw / pitch / roll in
 * degrees, x / y offset (1 = the avatar's width, +y up), sy squash (−0.05 = 5% lower).
 * handX / handY translate the grip (texture widths, +y up). handRoll turns the entire
 * grip, propRoll and propPitch turn only the held item (degrees).
 */
export type AvatarChannel = 'lid' | 'bend' | 'cut' | 'yaw' | 'pitch' | 'roll' | 'x' | 'y' | 'sy'
  | 'handX' | 'handY' | 'handRoll' | 'propRoll' | 'propPitch';

/** Easing of the segment that ends at a key: a name or cubic-bezier [x1, y1, x2, y2]. */
export type AvatarEase = 'linear' | 'in' | 'out' | 'inOut' | 'outBack' | [number, number, number, number];

/**
 * A key: [time (s), value, ease = 'inOut']. Eye channels may use 'base' (the value under
 * this clip, e.g. the held expression) or 'from' (the value when the clip started).
 */
export type AvatarKey = [number, number | 'base' | 'from'] | [number, number | 'base' | 'from', AvatarEase];

/** A keyframed action. End every track where it started (0 / 'base'). */
export interface AvatarClip {
  /** 'blink' clips play over other actions; any other clip replaces the one playing. */
  layer?: 'action' | 'blink';
  tracks: Partial<Record<AvatarChannel, AvatarKey[]>>;
}

export interface BotAvatarElement extends HTMLElement {
  /** Rig id: a built-in one ('rin') or one registered with BotAvatar.define(). */
  rig: string | null;
  /** URL of a pack .json (fetched once, shared by every element using it). */
  pack: string | null;
  track: AvatarTrack | null;
  /** "yaw pitch" in degrees (set an array [yaw, pitch] or a string); null = follow the pointer. */
  pose: string | null;
  /**
   * Where it looks while not following the pointer: "yaw pitch" in degrees (set an array or a
   * string). yaw > 0 = the viewer's right, pitch < 0 = up. null = the rig's idle pose ("12 -9").
   */
  idle: string | null;
  /** Reflected "x y z" direction. Clear to inherit the rig's light or [-0.23, 0.36, 0.88]. */
  get light(): string | null;
  set light(value: AvatarLight | string | null | undefined);
  /** Reflected turn shading strength. 0 disables shading. Clear to inherit the rig's setting. */
  get shade(): string | null;
  set shade(value: number | string | null | undefined);
  src: string | null;
  eyes: string | null;
  hair: string | null;
  back: string | null;
  palm: string | null;
  prop: string | null;
  hand: string | null;
  fallback: string | null;
  /** Held expression; switching goes through a blink. null = 'neutral'. */
  expression: AvatarExpression | (string & {}) | null;
  /** 'off': no idle blinking (it also doesn't blink with `pose` or reduced motion). */
  blink: 'off' | null;
  /** Play an action on top of the pointer following; resolves when it's over (or replaced). */
  play(action: AvatarAction | (string & {}) | AvatarClip): Promise<void>;
}

export interface BotAvatarStatic {
  /** Register (or live-update) a pack under an id: <bot-avatar rig="id">. */
  define(id: string, pack: AvatarPack): void;
  /** Forget a pack and free its GPU memory once no element shows it. */
  undefine(id: string): void;
  readonly rigs: Record<string, AvatarRig>;
  /** Actions for el.play(name); add your own. */
  readonly clips: Record<string, AvatarClip>;
  /** Expressions for el.expression; add your own, e.g. { lid: 0.35, bend: 0, cut: 0 }. */
  readonly expressions: Record<string, { lid: number; bend: number; cut: number }>;
}

declare global {
  interface Window {
    BotAvatar: BotAvatarStatic;
  }
  interface HTMLElementTagNameMap {
    'bot-avatar': BotAvatarElement;
  }
}
