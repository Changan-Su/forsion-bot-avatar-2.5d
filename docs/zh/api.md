# API

`<bot-avatar>` 元素及其 Vue、React 封装的参考。

## 属性和 props

所有属性同时也是元素上的 property（`el.pack = 'x.json'`、`el.pose = [10, -5]`、`el.idle = [0, 0]`）。在 Vue 和 React 组件里，它们是同名的 props。

| 属性 / prop | 说明 |
| --- | --- |
| `pack` | 头像包：import 进来的对象（Vue / React），或 `.json` 的 URL。URL 只请求一次，多个头像共用。头像包里的 rig 和各层都会用上，显式写的属性优先。 |
| `rig` | rig 的 id：内置的 `rin`，或用 `BotAvatar.define()`（Vue / React 里是 `defineAvatar()`）注册过的 id。多处共用同一个头像时很方便。 |
| `track` | `hover`（默认）：只在最近的 `[data-bot-zone]` 祖先里跟随鼠标；`page`：整页跟随。 |
| `pose` | `[yaw, pitch]`（度，也可以写成字符串 `"yaw pitch"`）。固定视线，不再跟鼠标。适合静态展示和调试，同时会关掉待机眨眼。 |
| `idle` | `[yaw, pitch]`（度，也可以写成 `"yaw pitch"`）。不跟随鼠标时看的方向，也就是默认朝向。`yaw` 为正看向屏幕右边，`pitch` 为负往上看；`"0 0"` 是正视前方。不写就用 rig 里的 `idle`（Rin 和制作出来的头像都是 `"12 -9"`，微微看向右上）。运行中改它，不在跟随鼠标的头像会平滑地转过去。 |
| `light` | 指向光源的方向。HTML 写成 `"x y z"`（也可用逗号分隔），Vue 和 React 还可传三元数组 `[x, y, z]`。 |
| `shade` | 转头时明暗变化的强度。组件传有限数字，`0` 关闭效果。 |
| `expression` | 保持的表情：`neutral`（默认）、`happy`、`angry`。见[表情和动作](expressions.md)。 |
| `blink` | `off`：不自动眨眼。 |
| `src` `hair` `back` `eyes` `palm` `prop` `hand` `fallback` | 不用头像包时，直接给各层图片，见[图层属性](#图层属性)。 |

Vue 深度监听 `pack`，React 在传入新的 `pack` 对象时更新。两者都会保持当前朝向。组件卸载时会自动释放显存。

## 实例光照

同一个头像包可以用在不同光照下。下面两个头像共用一个 URL，第二个关闭转头明暗。保持 `pack` 对象、URL 或 `rig` id 不变时，调光只重绘当前实例，即使固定了 `pose` 也会生效。组件不会重新注册或改写头像包，静态回退图不受影响。

```html
<bot-avatar pack="/avatars/mika.json" light="-1 1 2" shade="0.3"></bot-avatar>
<bot-avatar pack="/avatars/mika.json" shade="0"></bot-avatar>
```

方向向量的正轴分别朝右、朝上、朝向观察者。`-1 1 2` 表示光源在左上方、靠近观察者一侧。三个分量都要是有限数，不能全为零。Core 会归一化方向，向量长度不影响强度。`rig.eyes.light` 单独校正瞳色。

Core 对两项**分别**取值，依次使用有效的实例值、头像包中对应的 `rig.light` 或 `rig.shade`、引擎默认值。当前默认方向为 `[-0.23, 0.36, 0.88]`。外层包仍为 v1，只有 `rig.schemaVersion === 2` 时缺省强度才是 `0.45`，其余为 `0`。旧包没写强度时，只改方向看不到变化，还要设置非零强度。见[光照和相机](rig.md#光照和相机)。

组件省略 prop 或传 `null`、`undefined` 即可恢复该项继承。原生元素可以用 `el.light = null` 或 `el.removeAttribute('shade')`。空字符串和无效值也会回退。`el.light` 和 `el.shade` 读出的是属性字符串，移除后为 `null`。

> 请先加载支持实例光照的新版 Core。已发布的 0.1.2 会忽略这两个实例属性和 `rig.schemaVersion`，缺少 `rig.shade` 时始终用 `0`。如果旧版已经注册了 `<bot-avatar>`，再加载新版脚本也不会替换它。

## 图层属性

不用头像包的话，可以直接给各层图片。下面是从后往前的顺序。

| 属性 | 图层 |
| --- | --- |
| `back` | 可选。后发：整个头的轮廓，画在 `src` 后面。有它时，`src` 就只是脸。 |
| `src` | 头部图层（没有 `back` 时是整张图）。正方形、边长为 2 的幂最合适。 |
| `hair` | 可选。前发（脸前面的刘海和发束），比头稍微靠前。 |
| `eyes` | 可选。眼睛单独一层。sprite 模式下就是只有眼睛的 RGBA 图；mask 模式（目前只有旧的 `rin-side`）里 R 是眼睛覆盖度，G 是眼睛可以出现的范围（脸），B 是要擦掉的范围。 |
| `palm` `prop` `hand` | 可选。手掌在道具后面，小圆球或手指在道具前面。详见[手和道具](maker.md#手和道具)。 |
| `fallback` | 可选。没有 WebGL 时显示的平面图，默认用头像包里的平面图，再不行就用 `src`。 |

图片需要同源或带 CORS，data URL 随时可用。

## 事件

| 事件 | 触发时机 |
| --- | --- |
| `load` | 贴图加载完，头像已经画出来。Vue 里是 `@load`，React 里是 `onLoad`。 |

## 元素上的方法和属性

```js
const el = document.querySelector('bot-avatar')
await el.play('nod')      // 动作结束（或被下一个动作替换）时 resolve
el.expression = 'angry'   // 也可以写成属性 expression="angry"
```

| 成员 | 说明 |
| --- | --- |
| `play(action)` | 在跟随鼠标的基础上播放一个动作。`action` 可以是 `BotAvatar.clips` 里的名字（`blink`、`nod`、`shake`、`happy`、`angry`，或你自己加的），也可以直接传一个 clip 对象。返回 Promise。 |
| `expression` | 读取或设置保持的表情。 |
| `config` | 元素当前用的 rig（只读视图；它原来叫 `rig`，和 `rig` 属性冲突，所以改了名）。 |

## 样式

样式直接写在 `<bot-avatar>` 元素上。`width` 决定大小（默认 48px），`filter`、`opacity`、`transform` 等属性会作用到整幅画面，包括超出元素框的那部分 canvas。加 `hidden` 属性可以隐藏它。

canvas 在元素的 Shadow DOM 里，所以 `bot-avatar > canvas` 这类页面选择器选不到它；写在 `<bot-avatar>` 里的子元素也不会显示。

## 静态 API：`BotAvatar`

全局的 `window.BotAvatar`（也可以从元素的类上拿到）里放着各种注册表。

| 成员 | 说明 |
| --- | --- |
| `BotAvatar.define(id, pack)` | 用一个 id 注册头像包，之后就能写 `<bot-avatar rig="id">`。重新 define 同一个 id，会实时更新所有正在显示它的头像。 |
| `BotAvatar.undefine(id)` | 忘掉这个头像包；没有元素再显示它时释放显存。 |
| `BotAvatar.rigs` | 按 id 存放的 rig 参数，见[调参手册](rig.md)。 |
| `BotAvatar.clips` | `play(name)` 用的动作，可以自己加。 |
| `BotAvatar.expressions` | `expression` 用的表情，可以自己加，比如 `{ lid: 0.35, bend: 0, cut: 0 }`。 |

## Vue

```vue
<script setup>
import { ref, useTemplateRef } from 'vue'
import { BotAvatar } from '@bot-avatar/vue'
import pack from './mika.json'

const shade = ref(0.3)
const avatar = useTemplateRef('avatar')
// avatar.value?.el   → <bot-avatar> 元素
// avatar.value?.play('nod')
</script>

<template>
  <BotAvatar ref="avatar" :pack="pack" :light="[-1, 1, 2]" :shade="shade" />
  <button @click="shade = 0">关闭明暗</button>
  <button @click="shade = null">继承强度</button>
</template>
```

- `BotAvatar`：组件本身，暴露 `el`（指向元素的 ref）和 `play()`。
- `defineAvatar(id, pack)`：全局注册头像包（只在客户端），之后用 `<BotAvatar rig="id">`。
- `BotAvatarPlugin`：`app.use(BotAvatarPlugin)` 之后，所有模板里都能直接用 `<BotAvatar>`。

## React

```jsx
import { useRef, useState } from 'react'
import { BotAvatar } from '@bot-avatar/react'
import pack from './mika.json'

export function Portrait({ onReady }) {
  const ref = useRef(null)  // ref.current 就是 <bot-avatar> 元素，可调用 play('nod')
  const [shade, setShade] = useState(0.3)
  return (
    <>
      <BotAvatar ref={ref} pack={pack} light={[-1, 1, 2]} shade={shade} onLoad={onReady} />
      <button onClick={() => setShade(0)}>关闭明暗</button>
      <button onClick={() => setShade(null)}>继承强度</button>
    </>
  )
}
```

`BotAvatar` 会把 ref 转发给元素，也接受普通的 HTML 属性（`style`、`className` 等）。`defineAvatar(id, pack)` 在客户端全局注册头像包。

## TypeScript

类型随包一起发布，主要有：

- `AvatarPack`：头像包 JSON（`format`、`version`、`name`、`created`、`rig`、`layers`、`meta`）。
- `AvatarLight` 为只读三元组 `readonly [number, number, number]`，Vue 和 React 包也导出此类型。
- `AvatarRig`：rig 参数。
- `BotAvatarElement`：元素类型，含 `play()`。
- `AvatarTrack`（`'hover' | 'page'`）、`AvatarExpression`（`'neutral' | 'happy' | 'angry'`）、`AvatarAction`（`'blink' | 'nod' | 'shake' | 'happy' | 'angry'`）。
- `AvatarClip`、`AvatarChannel`、`AvatarKey`、`AvatarEase`：写自定义动作用。
- `BotAvatarProps`：Vue / React 组件的 props。

表情和动作的类型也接受任意字符串，所以自定义的名字不会报类型错误。Vue 和 React 包会重新导出这些类型。

## 行为

- **不跟随时**：默认微微看向右上（rig 的 `idle`），模仿录屏里的静止姿势；可以用 `idle` 属性改。
- **悬停某个区域**：头像看向鼠标。鼠标在头像正中时正视你，越远看得越偏（平滑饱和）。鼠标移开后，弹簧把它带回待机姿势。
- **待机眨眼**：每隔 2 到 6 秒眨一次（偶尔连眨两下），只在头像在屏幕上时。设了 `pose`、`blink="off"`，或系统开了「减少动态效果」时不眨。
- **减少动态效果**：系统开启后，动作只改眼睛，头不动。
- **没有 WebGL**：显示 `fallback` 平面图。
- **渲染开销**：所有头像共用一个离屏 WebGL 上下文，静止时调整光照也会重绘。
