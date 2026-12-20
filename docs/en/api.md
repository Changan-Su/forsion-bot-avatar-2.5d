# API

Reference for the `<bot-avatar>` element and its Vue and React wrappers.

## Attributes and props

Every attribute is also a property on the element (`el.pack = 'x.json'`, `el.pose = [10, -5]`, `el.idle = [0, 0]`). In the Vue and React components they are props with the same names.

| Attribute / prop | Description |
| --- | --- |
| `pack` | An avatar pack: an imported object (Vue / React), or the URL of a `.json` file. A URL is fetched once and shared by every avatar that uses it. Its rig and layers are used; explicit attributes still win. |
| `rig` | A rig id: the built-in `rin`, or an id registered with `BotAvatar.define()` (`defineAvatar()` in Vue / React), useful when several places share one avatar. |
| `track` | `hover` (default): follow the pointer only inside the closest `[data-bot-zone]` ancestor. `page`: follow it anywhere in the window. |
| `pose` | `[yaw, pitch]` in degrees (or the string `"yaw pitch"`). Freezes the gaze, so the avatar ignores the pointer. Handy for static or debug views; it also turns off idle blinking. |
| `idle` | `[yaw, pitch]` in degrees (or `"yaw pitch"`): where the avatar looks while it is not following the pointer, i.e. its default heading. A positive `yaw` looks to the viewer's right and a negative `pitch` looks up; `"0 0"` faces straight ahead. Without it, the rig's `idle` is used (`"12 -9"`, a little up and to the right, for Rin and for packs from the Maker). Changing it on the fly turns an avatar that isn't following the pointer smoothly toward the new heading. |
| `light` | Direction toward the light. Use `"x y z"` in HTML (commas also work). Vue and React also accept a tuple `[x, y, z]`. |
| `shade` | Strength of the shading as the head turns. Pass a finite number to the components. `0` disables the effect. |
| `expression` | The held expression: `neutral` (default), `happy` or `angry`. See [Expressions and actions](expressions.md). |
| `blink` | `off` disables idle blinking. |
| `src` `hair` `back` `eyes` `palm` `prop` `hand` `fallback` | Layer images, for use without a pack. See below. |

Vue watches the pack deeply. In React, pass a new pack object to update the avatar. Both preserve its current heading. When the component unmounts, its GPU memory is released.

## Per-avatar lighting

These two avatars share one URL. The second turns without shading. With the same `pack` object, URL or `rig` id, changing the lighting redraws only that instance, even with a fixed `pose`. The wrappers leave the pack and its registration unchanged. The flat fallback image is unaffected.

```html
<bot-avatar pack="/avatars/mika.json" light="-1 1 2" shade="0.3"></bot-avatar>
<bot-avatar pack="/avatars/mika.json" shade="0"></bot-avatar>
```

The positive axes point right, up and toward the viewer. With `-1 1 2`, the light comes from the upper left in front of the face. All three components must be finite and at least one must be nonzero. Core normalizes the vector, so its length has no effect on strength. `rig.eyes.light` adjusts eye color separately.

Core resolves **each setting independently**. It uses a valid instance value first, then the pack's `rig.light` or `rig.shade`, then the engine default. The current direction defaults to `[-0.23, 0.36, 0.88]`. The outer pack stays at v1. Missing strength defaults to `0.45` only when `rig.schemaVersion === 2`, and to `0` otherwise. For a legacy pack without a strength, set a nonzero strength as well as a direction to see shading. See [Light and camera](rig.md#light-and-camera).

Omit a prop or pass `null` or `undefined` to restore inheritance for that setting. On the element, use `el.light = null` or `el.removeAttribute('shade')`. Empty strings and invalid values also fall back. Reading `el.light` and `el.shade` returns the attribute strings, or `null` after removal.

> Load a Core build with per-avatar lighting first. The published 0.1.2 release ignores both instance attributes and `rig.schemaVersion`. It always uses `0` when `rig.shade` is missing. Once the old build has registered `<bot-avatar>`, loading another script cannot replace it.

## Layer attributes

Instead of a pack you can give the layers directly. They are listed back to front.

| Attribute | Layer |
| --- | --- |
| `back` | Optional. The back hair: the whole head outline, drawn behind `src`. When present, `src` is just the face. |
| `src` | The head layer (or the whole drawing when there is no `back`). A square, power-of-two image works best. |
| `hair` | Optional. The front hair (bangs and locks in front of the face), drawn slightly in front of the head. |
| `eyes` | Optional. The eyes as their own layer. In sprite mode this is the eyes alone as RGBA; in mask mode (only the legacy `rin-side`) R is eye coverage, G where the eyes may show, B the area to paint out. |
| `palm` `prop` `hand` | Optional. The palm sits behind the item. A small circle or fingers cover the handle in front. See [Hands and props](maker.md#hands-and-props). |
| `fallback` | Optional. A flat image shown when WebGL is unavailable. Defaults to the pack's flat drawing, else `src`. |

Images must be same-origin or CORS-enabled. Data URLs always work.

## Events

| Event | When |
| --- | --- |
| `load` | The layers have loaded and the avatar has been drawn. Vue: `@load`. React: `onLoad`. |

## Methods and properties on the element

```js
const el = document.querySelector('bot-avatar')
await el.play('nod')      // resolves when the action ends or is replaced by another
el.expression = 'angry'   // or the attribute expression="angry"
```

| Member | Description |
| --- | --- |
| `play(action)` | Plays an action on top of the pointer following. `action` is a name from `BotAvatar.clips` (`blink`, `nod`, `shake`, `happy`, `angry`, or your own) or a clip object. Returns a Promise. |
| `expression` | Get or set the held expression. |
| `config` | The rig the element is using (a read-only view; it used to be called `rig`, which clashed with the `rig` attribute). |

## Styling

Put styles on the `<bot-avatar>` element itself. `width` sets the size (48px by default), and properties such as `filter`, `opacity` and `transform` apply to the whole drawing, including the part of the canvas that extends past the box. The `hidden` attribute hides it.

The canvas lives in the element's shadow root, so page selectors such as `bot-avatar > canvas` do not reach it, and child elements placed inside `<bot-avatar>` are not shown.

## Static API: `BotAvatar`

The global `window.BotAvatar` (also reachable from the element's class) holds the registries.

| Member | Description |
| --- | --- |
| `BotAvatar.define(id, pack)` | Registers a pack under an id, so `<bot-avatar rig="id">` works. Defining the same id again live-updates every avatar already showing it. |
| `BotAvatar.undefine(id)` | Forgets the pack and frees its GPU memory once no element shows it. |
| `BotAvatar.rigs` | Rig parameters by id. See [Rig reference](rig.md). |
| `BotAvatar.clips` | Actions for `play(name)`. Add your own. |
| `BotAvatar.expressions` | Expressions for `expression`. Add your own, such as `{ lid: 0.35, bend: 0, cut: 0 }`. |

## Vue

```vue
<script setup>
import { ref, useTemplateRef } from 'vue'
import { BotAvatar } from '@bot-avatar/vue'
import pack from './mika.json'

const shade = ref(0.3)
const avatar = useTemplateRef('avatar')
// avatar.value?.el   → the <bot-avatar> element
// avatar.value?.play('nod')
</script>

<template>
  <BotAvatar ref="avatar" :pack="pack" :light="[-1, 1, 2]" :shade="shade" />
  <button @click="shade = 0">Disable shading</button>
  <button @click="shade = null">Inherit strength</button>
</template>
```

- `BotAvatar`: the component. It exposes `el` (a ref to the element) and `play()`.
- `defineAvatar(id, pack)`: registers a pack globally (client only), for `<BotAvatar rig="id">`.
- `BotAvatarPlugin`: `app.use(BotAvatarPlugin)` makes `<BotAvatar>` available in every template.

## React

```jsx
import { useRef, useState } from 'react'
import { BotAvatar } from '@bot-avatar/react'
import pack from './mika.json'

export function Portrait({ onReady }) {
  const ref = useRef(null)  // ref.current is the <bot-avatar> element. Call ref.current.play('nod')
  const [shade, setShade] = useState(0.3)
  return (
    <>
      <BotAvatar ref={ref} pack={pack} light={[-1, 1, 2]} shade={shade} onLoad={onReady} />
      <button onClick={() => setShade(0)}>Disable shading</button>
      <button onClick={() => setShade(null)}>Inherit strength</button>
    </>
  )
}
```

`BotAvatar` forwards its ref to the element. It also accepts all normal HTML attributes (`style`, `className`, …). `defineAvatar(id, pack)` registers a pack globally on the client.

## TypeScript

Types ship with the packages. The main ones:

- `AvatarPack`: the pack JSON (`format`, `version`, `name`, `created`, `rig`, `layers`, `meta`).
- `AvatarLight` is a `readonly [number, number, number]` tuple, also exported by the Vue and React packages.
- `AvatarRig`: the rig parameters.
- `BotAvatarElement`: the element, including `play()`.
- `AvatarTrack` (`'hover' | 'page'`), `AvatarExpression` (`'neutral' | 'happy' | 'angry'`), `AvatarAction` (`'blink' | 'nod' | 'shake' | 'happy' | 'angry'`).
- `AvatarClip`, `AvatarChannel`, `AvatarKey`, `AvatarEase`: for custom clips.
- `BotAvatarProps`: the props of the Vue and React components.

The expression and action types also accept any string, so custom names type-check. The Vue and React packages re-export these types.

## Behaviour

- **Idle:** when it is not following the pointer, the avatar looks slightly up and to the right by default (the rig's `idle`), copying the resting pose in the original recording. The `idle` attribute changes it.
- **Hover zones:** while the pointer is over a zone, the avatar looks at it. With the pointer right over the avatar it looks straight at you, and the further away it gets, the further it looks aside (smoothly saturating). When the pointer leaves, a spring brings it back to idle.
- **Idle blinking:** it blinks every 2 to 6 seconds (sometimes twice in a row), only while on screen. It does not blink when `pose` is set, when `blink="off"`, or when the system asks for reduced motion.
- **Reduced motion:** with "reduce motion" on, actions only change the eyes and the head stays still.
- **No WebGL:** the `fallback` flat image is shown.
- **Rendering cost:** all avatars share one offscreen WebGL context, and lighting changes also redraw a stationary avatar.
