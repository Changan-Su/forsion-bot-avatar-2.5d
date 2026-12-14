# bot-avatar gallery

[bot-avatar](https://github.com/Jaciezyt/bot-avatar) 的角色分享社区（位于 monorepo 的 `apps/gallery/`）：在 Maker 里做好的角色（avatar pack）可以发布到这里，其他人浏览、点赞，并一键导入到自己的 playground。

后端是一个 Cloudflare Worker（[Hono](https://hono.dev/) + D1），同一个 Worker 也托管 `apps/gallery/web` 构建出的前端静态资源（复用内部共享包 `@bot-avatar/ui` 与 `@bot-avatar/core`）；API 与页面同源。

*English summary at the end.*

## 目录结构

```
apps/gallery/
├── src/
│   ├── index.ts           Worker 入口：/api/* 交给 Hono，其余走静态资源（SPA fallback）
│   ├── app.ts             Hono app、统一错误格式
│   ├── env.ts             环境变量解析（ADMIN_GITHUB_IDS、PLAYGROUND_ORIGINS 等）
│   ├── http.ts            当前用户、封禁校验、JSON body、CSRF 校验、分页游标
│   ├── rate-limit.ts      基于 D1 的固定窗口限流与发布配额
│   ├── session.ts         HMAC 签名 cookie（会话、OAuth state）
│   ├── routes/auth.ts     GitHub OAuth 登录、登出、/api/me、仅本地回环可用的 dev login
│   ├── routes/avatars.ts  列表/搜索、详情、缩略图、pack 下载、发布/编辑/删除、点赞、标签、举报
│   ├── routes/admin.ts    举报列表、下架/隐藏/恢复、处理举报、封禁/解封用户
│   └── shared/
│       ├── types.ts       API 请求/响应类型（前后端共用）
│       └── validate.ts    pack、rig/meta 复杂度与元数据校验规则（前后端共用）
├── web/                   Vue 3 + Vite SPA 前端（复用 @bot-avatar/ui 与 @bot-avatar/core）
├── migrations/            D1 迁移（0001_init.sql、0002_security_hardening.sql、0003_avatar_origin_tags.sql）
├── dist/                  前端构建产物（由 pnpm build 生成，已 git-ignore）
└── test/                  Vitest（workerd + 真实 D1 + SPA + 前端单测）
```

## 本地开发

需要 Node 22+ 和 pnpm。命令既可在仓库根目录执行，也可进入 `apps/gallery/` 执行：

```sh
# 在仓库根目录
pnpm install
cp apps/gallery/.dev.vars.example apps/gallery/.dev.vars   # 填写下方“配置”一节里的值
pnpm --filter bot-avatar-gallery db:migrate:local          # = wrangler d1 migrations apply bot-avatar-gallery --local
pnpm dev:gallery                                           # = wrangler dev，默认 http://localhost:8787
```

若需要前端热更新（HMR），另开一个终端运行：

```sh
pnpm dev:gallery:web   # Vite dev server（http://localhost:5174），自动代理 /api 到 127.0.0.1:8787
```

此时记得在 `apps/gallery/.dev.vars` 中添加 `APP_ORIGINS=http://localhost:5174,http://127.0.0.1:5174`，使写请求通过同源 CSRF 校验。

本地 D1 数据存放在 `apps/gallery/.wrangler/state/`（已 git-ignore），删掉该目录即可清空数据。

没有配置 GitHub OAuth App 时，可以在 `apps/gallery/.dev.vars` 里设置 `DEV_LOGIN=1`，然后用页面顶栏的「开发登录」按钮或 `curl` 直接登录任意用户名（**仅在 `localhost`/`127.0.0.1` 回环主机生效，生产环境切勿设置**）：

```sh
curl -c cookies.txt -H 'Origin: http://localhost:8787' -H 'content-type: application/json' \
  -d '{"login":"alice"}' http://localhost:8787/api/dev/login
```

返回的 `githubId` 可直接填入 `ADMIN_GITHUB_IDS` 用于本地测试 `/admin` 审核后台。

其他常用命令（仓库根目录）：

```sh
pnpm typecheck          # 检查 @bot-avatar/ui、playground 和 gallery（含 Worker 与 web）
pnpm build:gallery      # 构建前端到 apps/gallery/dist
pnpm test:gallery       # 先构建前端，再跑 workerd 后端/SPA 测试与 web 前端单测
```

## 配置

### 1. GitHub OAuth App

在 GitHub → Settings → Developer settings → OAuth Apps → New OAuth App 创建应用：

| 字段 | 值 |
| --- | --- |
| Homepage URL | 站点地址，例如 `https://gallery.example.com` |
| Authorization callback URL | `https://<站点域名>/api/auth/callback` |

若 OAuth 平台审核或应用简介需填写法律条款地址，本站内置公开页面：
- **服务条款（Terms of Service）**：`https://<站点域名>/terms`（旧路径 `/rules` 自动重定向至此）
- **隐私政策（Privacy Policy）**：`https://<站点域名>/privacy`

本地开发建议**另建一个** OAuth App，回调地址填 `http://localhost:8787/api/auth/callback`（GitHub 一个 OAuth App 只能填一个回调地址）。

只申请公开资料权限（scope 为空）。登录时用 access token 读一次 `GET /user`，之后不保存 token。

### 2. 变量与 secrets

| 名称 | 类型 | 说明 |
| --- | --- | --- |
| `GITHUB_CLIENT_ID` | secret | OAuth App 的 Client ID |
| `GITHUB_CLIENT_SECRET` | secret | OAuth App 的 Client secret |
| `SESSION_SECRET` | secret | 签名 cookie 的密钥，至少 16 个字符，建议 `openssl rand -base64 32` |
| `ADMIN_GITHUB_IDS` | var 或 secret | 管理员的不可变 GitHub 数字用户 ID，逗号分隔（可通过 `https://api.github.com/users/<login>` 查看 `id`） |
| `PLAYGROUND_ORIGINS` | var | 允许跨域读取 pack 的源（bot-avatar playground），逗号分隔。默认 `https://bot-avatar.com` 和 `http://localhost:5173` |
| `APP_ORIGINS` | var（可选） | 除站点自身外，允许发起写请求的源。只在前端由另一个端口的 Vite dev server 代理 `/api` 时需要 |
| `DEV_LOGIN` | 仅本地 | `1` 时仅在 `localhost`/`127.0.0.1` 回环主机上开启 `POST /api/dev/login`。**生产环境不要设置** |
| `RATE_LIMIT_PUBLISH` / `_EDIT` / `_REPORT` / `_LIKE` / `_LOGIN` | var（可选） | 覆盖默认固定窗口限流阈值（正整数） |
| `AVATAR_DAILY_QUOTA` / `AVATAR_TOTAL_QUOTA` | var（可选） | 覆盖单用户 24 小时发布上限（默认 10）与账号总角色数上限（默认 50） |

本地写在 `apps/gallery/.dev.vars` 里；线上在 `apps/gallery/` 目录用 wrangler 设置：

```sh
cd apps/gallery
wrangler secret put GITHUB_CLIENT_ID
wrangler secret put GITHUB_CLIENT_SECRET
wrangler secret put SESSION_SECRET
wrangler secret put ADMIN_GITHUB_IDS    # 或写入 wrangler.jsonc 的 vars
```

### 3. 部署

```sh
cd apps/gallery
wrangler d1 create bot-avatar-gallery   # 把输出的 database_id 填进 apps/gallery/wrangler.jsonc
pnpm db:migrate:remote
pnpm deploy                             # 先构建前端，再 wrangler deploy
```

## 安全与审核设计

### 限流与发布配额

所有高成本写操作均通过 D1 `rate_limits` 表执行固定窗口限流，超限返回 `429 rate_limited` 与 `Retry-After` 头：

| 动作 | 默认限流 | 维度 |
| --- | --- | --- |
| 发布 (`publish`) | 10 次 / 10 分钟 | 用户 |
| 编辑 (`edit`) | 30 次 / 10 分钟 | 用户 |
| 举报 (`report`) | 10 次 / 1 小时 | 用户 |
| 点赞 (`like`) | 60 次 / 1 分钟 | 用户 |
| 登录 (`login`) | 20 次 / 1 分钟 | IP |

单用户同时受发布配额约束：滚动 24 小时最多发布 **10** 个角色、账号累计最多 **50** 个角色。

### 用户封禁与审核证据保护

- **封禁机制**：管理员可在 `/admin` 审核后台或通过 `POST /api/admin/users/:id/ban` 封禁/解封用户（不可封禁管理员自身或其他管理员）；封禁默认同时隐藏该作者全部已发布角色（`hideAvatars !== false`）。被封禁用户调用任意写接口均返回 `403 forbidden`，前端同步在发布页、个人页与详情页展示封禁提示并停用写操作入口。
- **证据留存**：
  - 处于 `hidden` 或 `removed` 状态的作品，作者不可编辑也不可删除（返回 403，前端同步隐藏操作入口并展示状态说明）。
  - 存在历史举报记录的作品，作者不可删除；管理员删除作品时，`reports` 表中的举报快照（含 `avatar_name`、`avatar_author_id`）仍会保留用于审计。
  - 每次 `PATCH /api/avatars/:id` 都会递增 `content_version`，因此先前举报被忽略后若作者再修改内容，用户可针对新版本重新举报。
- **管理员身份校验**：基于不可变的 GitHub 数字 ID（`ADMIN_GITHUB_IDS`），避免 GitHub 改名导致的权限漂移或抢注风险。

### 会话：签名 cookie，而不是 sessions 表

登录态是一个 HMAC-SHA256 签名的 cookie（`gallery_session`），内容只有用户 id 和过期时间（30 天）。属性为 `HttpOnly; Secure; SameSite=Lax; Path=/`。

选择签名 cookie 而不是 D1 sessions 表，原因如下：

- 每个请求本来就要按主键读一次 `users` 行，拿到最新的 login、封禁状态和管理员身份。sessions 表会再多一次读，登录时还要多一次写，并且要定期清理过期行。
- 社区没有"强制下线某个会话"的需求。真要全体下线，轮换 `SESSION_SECRET` 即可。

OAuth 的 `state` 也放在一个签名的短期 cookie 里（`gallery_oauth_state`，10 分钟，`Path=/api/auth`）。回调时先比对 state，比对成功后才会请求 GitHub。登录后的跳转地址只允许站内路径，避免开放重定向。

### CSRF

所有非 GET 的 `/api` 请求都必须带上与站点同源的 `Origin`（或 `APP_ORIGINS` 里列出的源）。没有 `Origin` 时，必须带 `Sec-Fetch-Site: same-origin`，否则返回 403。再加上会话 cookie 本身是 `SameSite=Lax`，构成双重防护。

### pack 校验（服务端强制）

规则写在 `src/shared/validate.ts`，前端可以复用：

- pack 序列化后不超过 **1 MB**（`MAX_PACK_BYTES`），请求体上限是 1 MB + 16 KB。
- `format === "bot-avatar-pack"`、`version === 1`、`rig` 是对象、`layers.face` 必须存在。
- `rig`（≤ 32 KB）与 `meta`（≤ 16 KB）均校验结构深度（≤ 8）与节点总数（≤ 512），防止填充垃圾 JSON。
- `layers` 只允许 `face`、`back`、`hair`、`eyes`、`flat` 这几个键。每个值必须是 `data:image/(webp|png|jpeg);base64,` 开头的字符串，并且文件头要与声明的类型一致；`face` 以外的值可以是 `null`。外链 URL、SVG、`javascript:` 等一律拒绝。
- 只保留已知字段（例如 Maker 的 `debug` 字段会被丢掉）。
- 名称不超过 40 个字符，描述不超过 500 个字符。

### 角色归属与标签

发布时必须显式选择角色归属。列表和详情均返回 `isOriginal`、`sourceTag`、`characterTag` 和完整的 `tags`。身份标签排在最前，其他标签按字母排序。身份字段和 `avatar_tags` 在同一批 D1 操作中更新。

- 原创角色传 `isOriginal: true`。系统清空出处和角色名字段并添加 `original`，还能添加 7 个标签。
- 非原创角色传 `isOriginal: false`，并填写作品出处 `sourceTag` 和角色名 `characterTag`，例如 `yuru-camp` 和 `nadeshiko`。两者可以同名，所有标签均禁止使用 `original`。
- 每个标签最多 24 个 Unicode 码点。先做 NFKC 规范化，去除首尾空白和可选的前导 `#`，转为小写并把内部空白替换成 `-`。允许文字、数字、组合标记及 `- _ .`。身份和附加标签合计最多 8 个，重复项只计一次。
- 编辑时省略 `tags` 会保留附加标签，传空数组可清空附加标签。服务端会根据合并后的归属重新生成身份标签。迁移前的作品归属字段为 `null`，首次编辑须补齐。编辑页仅在旧标签含 `original` 时预填原创。
- 发布和编辑可用方向键和回车选择已有标签，也可直接输入新标签。

### 首页搜索

输入关键词后按回车，搜索公开作品的名称和标签（含出处和角色名），不搜索简介。公开列表 `GET /api/avatars` 解析 `q` 的前 200 个字符，最多使用前 8 个有效条件。

- 空格和 `+` 都表示 AND。例如 `Rin camp` 和 `Rin+camp` 都要求两个词分别命中名称或标签，可跨字段匹配。
- 双引号内的空格和加号按字面搜索。例如 `"A B"` 是一个短语，`"C++"` 保留两个加号。未闭合的引号延续到末尾。
- `#tag` 只精确匹配规范化标签。例如 `#yuru` 不匹配 `yuru-camp`，`#"Yuru Camp"` 匹配 `yuru-camp`。要搜名称中的井号，可写 `"#abc"`。单独的 `#` 和空条件会被忽略，仅含分隔符或空标签的查询不返回作品。
- 点击联想项或用方向键选中后按回车，会将当前词替换为一个精确标签筛选（`tag`）。再次选择会替换该标签，其余关键词和作者条件仍生效。也可从热门前 24 个标签中选择，再点已选标签或「全部标签」取消。
- 分享链接保留 `q`、`tag`、`author` 和 `sort`。手动构造 URL 时请编码查询值，例如 `"C++" #art` 写作 `?q=%22C%2B%2B%22+%23art`。

### 数据与成本

全部数据存在 D1，不使用 R2：pack 只有几百 KB，可以直接放进一行。D1 按**扫描的行数**计费，所以：

- 作品列表使用 keyset 游标分页，精确标签筛选使用 `avatar_tags` 的索引。名称和标签子串搜索使用 `LIKE`，可能扫描全部候选行。标签聚合响应可缓存 60 秒。
- 列表接口只读元数据列，**不读** `pack` 和 `thumb`。缩略图走单独的 `GET /api/avatars/:id/thumb`，采用短 `public, max-age=300` 配合 `ETag` 协商缓存；编辑或状态变更都会推进 `updated_at` 轮换 ETag，下架后对公众返回 404 + `no-store`。
- `like_count` 是冗余计数，每次点赞或取消点赞时，在同一事务里从 `likes` 表重新计算。

## API

所有接口都在 `/api` 下，返回 JSON。错误统一为 `{ "error": { "code", "message" } }`，code 与 HTTP 状态码一一对应：

| code | 状态码 |
| --- | --- |
| `bad_request`、`invalid_pack` | 400 |
| `unauthorized` | 401 |
| `forbidden` | 403 |
| `not_found` | 404 |
| `conflict` | 409 |
| `gone` | 410 |
| `payload_too_large` | 413 |
| `rate_limited` | 429 |

类型定义见 `apps/gallery/src/shared/types.ts`。

| 方法与路径 | 权限 | 说明 |
| --- | --- | --- |
| `GET /api/auth/login?returnTo=/path` | — | 跳转到 GitHub 授权（受 IP 限流） |
| `GET /api/auth/callback` | — | GitHub 回调，登录后跳回 `returnTo` |
| `POST /api/auth/logout` | — | 登出 |
| `GET /api/me` | — | 当前用户（`null` 表示未登录），含 `isAdmin`、`banned`、`bannedAt`、`banReason` |
| `GET /api/me/avatars` | 登录 | 自己的角色，包括 `hidden` 和 `removed` |
| `GET /api/avatars?q&tag&author&sort=new\|popular&cursor&limit` | — | 公开列表（仅 `published`），每页默认 24 条，最多 48 条 |
| `GET /api/avatars/:id` | — | 详情，含 `likedByMe`、`isMine`、`packUrl`。非公开条目只有作者和管理员能看 |
| `GET /api/avatars/:id/thumb` | — | 缩略图（`flat` 或 `face`），`max-age=300` + `ETag` |
| `GET /api/avatars/:id/pack` | — | pack JSON。对 `PLAYGROUND_ORIGINS` 里的源返回 CORS 头。`hidden`/`removed` 时对公众返回 410 |
| `POST /api/avatars` | 未封禁用户 | `{ name, description?, isOriginal, sourceTag?, characterTag?, tags?, pack, agreeDisclaimer: true }`，返回 201 和详情 |
| `PATCH /api/avatars/:id` | 未封禁作者 | 可局部修改名称、简介、归属、标签和角色包，递增 `content_version`。`hidden`/`removed` 不可编辑 |
| `DELETE /api/avatars/:id` | 未封禁作者或管理员 | 删除作品、点赞与标签（保留举报审计记录）。作者不可删除被审核或有举报记录的作品 |
| `POST /api/avatars/:id/like` / `DELETE …/like` | 未封禁用户 | 幂等，返回 `{ liked, likeCount }` |
| `GET /api/tags?q&limit` | — | 仅统计公开作品。按规范化的 `q` 搜索子串，优先前缀匹配，再按作品数降序、标签升序。空查询返回热榜，默认 30 项，上限 100 |
| `POST /api/avatars/:id/report` | 未封禁用户 | `{ reason: copyright\|inappropriate\|other, detail? }`，每个作品版本每人限举报一次（且同时最多一条 `open` 举报） |
| `GET /api/admin/reports?status=open\|resolved\|dismissed\|all&cursor` | 管理员 | 举报列表（含作者与举报人封禁状态、作品删除标记），默认只看 `open` |
| `POST /api/admin/avatars/:id/status` | 管理员 | `{ action: hide\|remove\|restore }`，同步推进 `updated_at` 刷新 ETag |
| `POST /api/admin/reports/:id` | 管理员 | `{ action: resolve\|dismiss }` |
| `POST /api/admin/users/:id/ban` | 管理员 | `{ action: ban\|unban, reason?, hideAvatars? }`，封禁/解封用户（封禁默认隐藏其已发布角色） |
| `POST /api/dev/login` | 仅 `DEV_LOGIN=1` 且本地回环主机 | `{ login, githubId? }`，本地免 OAuth 登录 |

---

## English

The community gallery for [bot-avatar](https://github.com/Jaciezyt/bot-avatar) characters, living under `apps/gallery/` in the monorepo. Avatar packs made in the Maker can be published here; others browse them, like them, and import them into the Playground in one click. A single Cloudflare Worker (Hono + D1) serves the `/api` backend and the Vue 3 SPA (`apps/gallery/web`, built on `@bot-avatar/ui` and `@bot-avatar/core`) from the same origin.

**Character origin and tags**

Publishing and the first edit of a legacy avatar require an explicit origin. Set `isOriginal` to true for an automatic `#original` tag. For fan works, set it to false and supply both `sourceTag` and `characterTag`. All tags participate in search, including origin tags, which appear first on cards and in details. The limit is eight distinct tags of up to 24 Unicode code points each. Use `GET /api/tags?q=camp&limit=12` to search published tags beyond the top 24. Prefix matches rank first, followed by popularity and tag name.

**Local development (from repo root):**

```sh
pnpm install
cp apps/gallery/.dev.vars.example apps/gallery/.dev.vars
pnpm --filter bot-avatar-gallery db:migrate:local
pnpm dev:gallery        # wrangler dev on http://localhost:8787
pnpm dev:gallery:web    # optional Vite HMR on http://localhost:5174 (set APP_ORIGINS in .dev.vars)
```

Without a GitHub OAuth app, set `DEV_LOGIN=1` in `apps/gallery/.dev.vars` and sign in on `localhost`/`127.0.0.1` via the header's Dev Sign In modal or `POST /api/dev/login {"login":"alice"}` (loopback only; never set in production). Add the returned `githubId` to `ADMIN_GITHUB_IDS` to access `/admin`. Run `pnpm typecheck`, `pnpm build:gallery`, and `pnpm test:gallery` from the repo root to verify the Worker, D1 migrations, SPA fallback, and web unit tests.

**GitHub OAuth App & secrets:** set the Homepage URL to `https://<your domain>` and the callback URL to `https://<your domain>/api/auth/callback` (use a separate OAuth app with `http://localhost:8787/api/auth/callback` for local dev). Public OAuth legal pages are served at `https://<your domain>/terms` (Terms of Service; legacy `/rules` redirects here) and `https://<your domain>/privacy` (Privacy Policy), both linked from the global site footer and publish page. No scopes are requested; the access token is used once and never stored. Set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `SESSION_SECRET` (32+ random bytes) via `wrangler secret put` in `apps/gallery/`. Configure vars:
- `ADMIN_GITHUB_IDS`: comma-separated immutable numeric GitHub user IDs with admin rights.
- `PLAYGROUND_ORIGINS`: origins allowed to fetch packs cross-origin.
- `APP_ORIGINS` (optional): extra origins allowed to send write requests (e.g., Vite dev server).
- `RATE_LIMIT_*`, `AVATAR_DAILY_QUOTA`, `AVATAR_TOTAL_QUOTA` (optional): override default rate limits and quotas.
- `DEV_LOGIN`: local loopback only.

**Deploy:** inside `apps/gallery/`, run `wrangler d1 create bot-avatar-gallery`, put the `database_id` in `apps/gallery/wrangler.jsonc`, then run `pnpm db:migrate:remote` and `pnpm deploy`.

**Moderation, rate limits & quotas:**
- Fixed-window D1 rate limits: publish (10/10m), edit (30/10m), report (10/1h), like (60/1m), login (20/1m per IP).
- Per-user publish quotas: 10 avatars per rolling 24 hours, 50 avatars total.
- User bans (`POST /api/admin/users/:id/ban`): admins can ban/unban users from `/admin` (hiding published avatars by default); banned users get 403 on all writes and clear UI notices.
- Evidence preservation: authors cannot edit or delete `hidden`/`removed` avatars or delete avatars with reports; `reports` rows survive deletion; editing increments `content_version` so modified avatars can be re-reported.
- Thumbnails use short `public, max-age=300` + ETag rotation on edit/status changes; non-published items return 404 + `no-store` publicly.
