# 开发指南

## 仓库结构

这是一个 pnpm workspace。

| 目录 | 包名 | 内容 |
| --- | --- | --- |
| `packages/core` | `@bot-avatar/core` | `<bot-avatar>` 自定义元素（渲染器）；`@bot-avatar/core/rin` 是内置 Rin 的贴图 |
| `packages/vue` | `@bot-avatar/vue` | Vue 3 封装 |
| `packages/react` | `@bot-avatar/react` | React 封装 |
| `packages/maker` | `@bot-avatar/maker` | 拆层（分层 SVG 或两张图变成头像包）、提示词、保存头像的存储 |
| `packages/ui` | `@bot-avatar/ui`（私有） | 内部共享设计 Token、基础样式、主题 composable、图标与 Vue UI 组件（供 Playground 与 Gallery 共用） |
| `apps/playground` | — | 网站：Vite + Vue 3 + TS，包含首页、文档和制作头像三个部分 |
| `apps/gallery` | `bot-avatar-gallery`（私有） | 社区角色画廊（[gallery.bot-avatar.com](https://gallery.bot-avatar.com)）：Cloudflare Workers + Hono + D1 后端与 `apps/gallery/web` Vue 3 前端 |
| `tools/` | — | 素材处理脚本和检查页 |
| `assets/` | — | Rin 的各层，以及生成的原始图片 |

## 脚本

```sh
pnpm install
pnpm dev              # 打开 playground 网站 http://127.0.0.1:5173
pnpm build            # 构建 playground 到 apps/playground/dist（静态站，hash 路由，可放在任意子路径）
pnpm dev:gallery      # 启动社区后端 Worker + D1（http://127.0.0.1:8787，配置见 apps/gallery/README.md）
pnpm dev:gallery:web  # 启动社区前端 Vite HMR（http://127.0.0.1:5174，代理 /api 到 127.0.0.1:8787）
pnpm build:gallery    # 构建社区前端到 apps/gallery/dist
pnpm test:gallery     # 运行社区 workerd + D1 + SPA 与前端单测
pnpm typecheck        # 检查 @bot-avatar/ui、playground 和 gallery（含 Worker 与 web）
```

网站用的是 ES module，需要通过 http 打开（`pnpm dev` 或 `vite preview`），不能直接双击 `file://`。`tools/` 里的检查页是普通 script，可以直接用 `file://`。

Playground（[bot-avatar.com](https://bot-avatar.com)）的「发布到社区」和 `#/import?pack=…` 与同仓库的社区应用 `apps/gallery`（正式地址 [gallery.bot-avatar.com](https://gallery.bot-avatar.com)）对接。社区地址默认指向 `https://gallery.bot-avatar.com`，可在构建时通过 `VITE_GALLERY_ORIGIN` 覆盖（例如 `VITE_GALLERY_ORIGIN=http://127.0.0.1:8787 pnpm dev`）；开发服务器另外接受本地 `http://localhost:8787` / `http://127.0.0.1:8787` 上的头像包。本地开发社区画廊的入口为 `pnpm dev:gallery`（需要前端热更新时可另开终端运行 `pnpm dev:gallery:web`），环境变量（`.dev.vars`）、本地 D1 迁移、`DEV_LOGIN` / OAuth、`ADMIN_GITHUB_IDS` 与 Workers 部署流程详见 `apps/gallery/README.md`。Playground 侧的对接代码在 `apps/playground/src/lib/gallery.ts`，导入说明见[从社区导入](maker.md#从社区导入)。

## 重新生成 Rin 的素材

1. 用 `tools/agy-prompts/1-front-view.md` 让 agy 的 `image-generator` 出几张正脸（参考图是原图垫绿底），挑一张。
2. 用 `tools/agy-prompts/2-remove-bangs.md` 让它在那张图上**只去掉刘海**（必须和原图逐像素对齐）。
3. 运行 `tools/prep_front_layers.py <正脸.jpg> <去刘海.jpg> <项目目录>`：它会拆层、抠绿、生成 `packages/core/src/rin-front-texture.js`，并打印眼睛位置等参数。现在它还会把眼睛输出成一层 sprite，脸层里眼睛的位置补成肤色。需要 Pillow、NumPy、SciPy。
4. 换了图的话，按打印出来的数值更新 `rigs.rin`。

Rin 用到的两张生成图在 `assets/generated/`。

## 检查工具

这些 `.mjs` 脚本需要 Node.js 22 或更新版本（内置 WebSocket）。`film.mjs` 和 `maker-run.mjs` 可以用任意 Chromium 内核浏览器（Chrome、Edge、Chromium）无头运行。默认会在标准安装位置查找：macOS 上找 Chrome，Windows 上先找 Edge、再找 Chrome，Linux 上找 Chrome 或 Chromium。要换浏览器或安装位置，把 `BROWSER_PATH` 设为其可执行文件的完整路径：

```sh
BROWSER_PATH="/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" node tools/film.mjs ...
```

```powershell
$env:BROWSER_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
```

两个脚本都有超时（`film.mjs` 60 秒，`maker-run.mjs` 120 秒），并且无论正常结束、出错还是 Ctrl+C，都会关闭浏览器并删除临时配置目录。下方其余示例使用 macOS 上的 Chrome。

- `tools/poses.html?y=-18,0,18&p=-12,0,8&s=300`：一次摆出多个固定姿势（`y` 是左右、`p` 是上下、`s` 是尺寸），还能用 URL 临时改参数（`lw`、`ll`、`blur`、`straight`、`nolocks`、`noshell`、`side` 等，见文件里的脚本）。截图的命令：

```sh
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --use-angle=metal --allow-file-access-from-files --virtual-time-budget=3000 --window-size=2000,460 --screenshot=out.png "file://$PWD/tools/poses.html?y=-18,-14,0,14,18&p=0&s=300"
```

- `node tools/film.mjs <输出目录> "http://127.0.0.1:5173/#/"`：鼠标快速从左甩到右的连拍，附带每帧的头部 / 龙须角度（用来看甩动和回弹）。
- `tools/streak_scan.py <截图...>`：找远离实体像素的淡色细线（龙须被挤扁时会出现）。噪声不小，只适合粗筛，确认还是要放大看图。
- `tools/maker-test.html?f=正脸.png&a=去刘海.png&y=-18,0,18&p=-12,0,8&s=220`：用两张图跑一遍拆层，摆出姿势网格和各层贴图（加 `&r=改色.png` 带上可选的第三张图，加 `&debug=1` 还会显示中间的遮罩）。需要 http（图片要同源），例如在上一级目录运行 `python3 -m http.server`。
- `node tools/maker-run.mjs "<maker-test.html 的 URL>" out.png [pack.json]`：无头运行上面这页，截图并打印识别结果和 rig。

## 回归习惯

每次改动之后都要跑这些检查。它们怎样发现真实的问题，见[踩坑记录](pitfalls.md)。

- Rin 和 `HEAD` 逐像素对比。
- 十来个角色的姿势网格。
- 动了拆层时，十来个角色的各层和 `HEAD` 逐像素对比，有变化的逐个看。
- 网站的端到端测试：`npm run dev` 之后上传两张图、调滑块、保存、重新打开、点选肤色、导入，并检查首页的演示列表。
- 动了组件时，再跑 Vue / React 测试 app、SSR 和 `tsc`。
- 动了表情 / 动作时，逐帧看每个动作，并在 50 px 小图上再看一遍。
- 永远用全尺寸、转头的姿势检查，不要只看缩略图。
- 改之前先备份，并给出前后对比图。
