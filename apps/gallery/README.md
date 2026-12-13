# bot-avatar gallery

[bot-avatar](https://github.com/Jaciezyt/bot-avatar) 的角色分享社区：在 Maker 里做好的角色（avatar pack）可以发布到这里，其他人浏览、点赞，并一键导入到自己的 playground。

后端是一个 Cloudflare Worker（[Hono](https://hono.dev/) + D1），同一个 Worker 也托管前端静态资源；API 与页面同源。

*English summary at the end.*

## 目录结构

```
src/
  index.ts           Worker 入口：/api/* 交给 Hono，其余走静态资源（SPA fallback）
  app.ts             Hono app、统一错误格式
  routes/auth.ts     GitHub OAuth 登录、登出、/api/me、本地开发用的 dev login
  routes/avatars.ts  列表/搜索、详情、缩略图、pack 下载、发布/编辑/删除、点赞、标签、举报
  routes/admin.ts    举报列表、下架/恢复、处理举报
  session.ts         HMAC 签名 cookie（会话、OAuth state）
  http.ts            当前用户、JSON body、CSRF 校验、分页游标
  shared/types.ts    API 请求/响应类型（前端直接 import）
  shared/validate.ts pack 与元数据的校验规则（前后端共用）
migrations/          D1 迁移
dist/                前端构建产物（由 pnpm build 生成，已 git-ignore）
test/                Vitest（在 workerd 里跑，带真实 D1）
```

## 本地开发

需要 Node 22+ 和 pnpm。

```sh
pnpm install
cp .dev.vars.example .dev.vars   # 填写下面“配置”一节里的值
pnpm db:migrate:local            # = wrangler d1 migrations apply bot-avatar-gallery --local
pnpm dev                         # = wrangler dev，默认 http://localhost:8787
```

本地 D1 数据存放在 `.wrangler/state/`（已 git-ignore），删掉这个目录就能清空数据。

没有配置 GitHub OAuth App 时，可以在 `.dev.vars` 里设置 `DEV_LOGIN=1`，然后用 dev login 直接登录任意用户名（**只用于本地**，生产环境不要设置）：

```sh
curl -c cookies.txt -H 'Origin: http://localhost:8787' -H 'content-type: application/json' \
  -d '{"login":"alice"}' http://localhost:8787/api/dev/login
```

其他命令：

```sh
pnpm typecheck   # tsc --noEmit
pnpm test        # vitest run（包含 D1 迁移，无需额外准备）
```

## 配置

### 1. GitHub OAuth App

在 GitHub → Settings → Developer settings → OAuth Apps → New OAuth App 创建应用：

| 字段 | 值 |
| --- | --- |
| Homepage URL | 站点地址，例如 `https://gallery.example.com` |
| Authorization callback URL | `https://<站点域名>/api/auth/callback` |

本地开发建议**另建一个** OAuth App，回调地址填 `http://localhost:8787/api/auth/callback`（GitHub 一个 OAuth App 只能填一个回调地址）。

只申请公开资料权限（scope 为空）。登录时用 access token 读一次 `GET /user`，之后不保存 token。

### 2. 变量与 secrets

| 名称 | 类型 | 说明 |
| --- | --- | --- |
| `GITHUB_CLIENT_ID` | secret | OAuth App 的 Client ID |
| `GITHUB_CLIENT_SECRET` | secret | OAuth App 的 Client secret |
| `SESSION_SECRET` | secret | 签名 cookie 的密钥，至少 16 个字符，建议 `openssl rand -base64 32` |
| `ADMIN_GITHUB_IDS` | var 或 secret | 管理员的不可变 GitHub 数字用户 ID，逗号分隔 |
| `PLAYGROUND_ORIGINS` | var | 允许跨域读取 pack 的源（bot-avatar playground），逗号分隔。默认 `https://bot-avatar.com` 和 `http://localhost:5173` |
| `APP_ORIGINS` | var（可选） | 除站点自身外，允许发起写请求的源。只在前端由另一个端口的 Vite dev server 代理 `/api` 时需要 |
| `DEV_LOGIN` | 仅本地 | `1` 时仅在 `localhost`/`127.0.0.1` 上开启 `POST /api/dev/login`。**生产环境不要设置** |

本地写在 `.dev.vars` 里；线上用 wrangler 设置：

```sh
wrangler secret put GITHUB_CLIENT_ID
wrangler secret put GITHUB_CLIENT_SECRET
wrangler secret put SESSION_SECRET
wrangler secret put ADMIN_GITHUB_IDS    # 或直接改 wrangler.jsonc 的 vars
```

### 3. 部署

```sh
wrangler d1 create bot-avatar-gallery   # 把输出的 database_id 填进 wrangler.jsonc
pnpm db:migrate:remote
pnpm deploy
```

## 设计说明

### 会话：签名 cookie，而不是 sessions 表

登录态是一个 HMAC-SHA256 签名的 cookie（`gallery_session`），内容只有用户 id 和过期时间（30 天）。属性为 `HttpOnly; Secure; SameSite=Lax; Path=/`。

选择签名 cookie 而不是 D1 sessions 表，原因如下：

- 每个请求本来就要按主键读一次 `users` 行，拿到最新的 login 和管理员身份。sessions 表会再多一次读，登录时还要多一次写，并且要定期清理过期行。
- 社区没有"强制下线某个会话"的需求。真要全体下线，轮换 `SESSION_SECRET` 即可。

代价是单个会话不能在服务端提前作废，只能等它过期或轮换密钥。删除 `users` 行后，对应的 cookie 会立刻失效。

OAuth 的 `state` 也放在一个签名的短期 cookie 里（`gallery_oauth_state`，10 分钟，`Path=/api/auth`）。回调时先比对 state，比对成功后才会请求 GitHub。登录后的跳转地址只允许站内路径，避免开放重定向。

### CSRF

所有非 GET 的 `/api` 请求都必须带上与站点同源的 `Origin`（或 `APP_ORIGINS` 里列出的源）。没有 `Origin` 时，必须带 `Sec-Fetch-Site: same-origin`，否则返回 403。再加上会话 cookie 本身是 `SameSite=Lax`，构成双重防护。

### pack 校验（服务端强制）

规则写在 `src/shared/validate.ts`，前端可以复用：

- pack 序列化后不超过 **1 MB**（`MAX_PACK_BYTES`）。目前最大的样本（bot-avatar 仓库的 `avatars/nadeshiko.json`）约 199 KB。请求体上限是 1 MB + 16 KB。
- `format === "bot-avatar-pack"`、`version === 1`、`rig` 是对象、`layers.face` 必须存在。格式见 bot-avatar 仓库 `docs/en/maker.md` 的 Pack format 一节。
- `layers` 只允许 `face`、`back`、`hair`、`eyes`、`flat` 这几个键。每个值必须是 `data:image/(webp|png|jpeg);base64,` 开头的字符串，并且文件头要与声明的类型一致；`face` 以外的值可以是 `null`。外链 URL、SVG、`javascript:` 等一律拒绝。
- 只保留已知字段（例如 Maker 的 `debug` 字段会被丢掉）。
- 名称不超过 40 个字符，描述不超过 500 个字符。标签最多 8 个，每个不超过 24 个字符，并会做规范化：NFKC、去空白、转小写、内部空白变成 `-`、去重。

### 数据与成本

全部数据存在 D1，不使用 R2：pack 只有几百 KB，可以直接放进一行。D1 按**扫描的行数**计费，所以：

- 列表、搜索、标签、作者、举报等查询都有索引同时覆盖过滤和排序，用 keyset 游标分页，每页只扫描大约 `limit` 行（可以用 `EXPLAIN QUERY PLAN` 验证）。按名称搜索（`q`，`LIKE`）是唯一没有索引的过滤条件。
- 列表接口只读元数据列，**不读** `pack` 和 `thumb`。缩略图走单独的 `GET /api/avatars/:id/thumb`，采用短 `max-age=300` 配合 `ETag` 协商缓存，下架后返回 404 + `no-store`。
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

类型定义见 `src/shared/types.ts`。

| 方法与路径 | 权限 | 说明 |
| --- | --- | --- |
| `GET /api/auth/login?returnTo=/path` | — | 跳转到 GitHub 授权 |
| `GET /api/auth/callback` | — | GitHub 回调，登录后跳回 `returnTo` |
| `POST /api/auth/logout` | — | 登出 |
| `GET /api/me` | — | 当前用户（`null` 表示未登录），含 `isAdmin` |
| `GET /api/me/avatars` | 登录 | 自己的角色，包括 hidden 和 removed |
| `GET /api/avatars?q&tag&author&sort=new\|popular&cursor&limit` | — | 公开列表（仅 published），每页默认 24 条，最多 48 条 |
| `GET /api/avatars/:id` | — | 详情，含 `likedByMe`、`isMine`、`packUrl`。非公开条目只有作者和管理员能看 |
| `GET /api/avatars/:id/thumb` | — | 缩略图（pack 的 `flat` 图层，没有时用 `face`） |
| `GET /api/avatars/:id/pack` | — | pack JSON。对 `PLAYGROUND_ORIGINS` 里的源返回 CORS 头。hidden 或 removed 时返回 410 |
| `POST /api/avatars` | 登录 | `{ name, description?, tags?, pack, agreeDisclaimer: true }`，返回 201 和详情 |
| `PATCH /api/avatars/:id` | 作者 | 修改 `name`、`description`、`tags`、`pack` 中的任意几项。被 removed 的条目不能编辑 |
| `DELETE /api/avatars/:id` | 作者或管理员 | 连同点赞、标签、举报一起删除 |
| `POST /api/avatars/:id/like` / `DELETE …/like` | 登录 | 幂等，返回 `{ liked, likeCount }` |
| `GET /api/tags?limit` | — | 公开角色中的热门标签及数量 |
| `POST /api/avatars/:id/report` | 登录 | `{ reason: copyright\|inappropriate\|other, detail? }`，同一用户对同一条目只能举报一次（重复返回 409） |
| `GET /api/admin/reports?status=open\|resolved\|dismissed\|all&cursor` | 管理员 | 举报列表，默认只看 open |
| `POST /api/admin/avatars/:id/status` | 管理员 | `{ action: hide\|remove\|restore }`，同步刷新 `updated_at`。下架后作者不能编辑或删除 |
| `POST /api/admin/reports/:id` | 管理员 | `{ action: resolve\|dismiss }` |
| `POST /api/admin/users/:id/ban` | 管理员 | `{ action: ban\|unban, reason?, hideAvatars? }`，封禁/解封用户 |
| `POST /api/dev/login` | 仅 `DEV_LOGIN=1` 且本地回环主机 | `{ login, githubId? }`，本地免 OAuth 登录 |

---

## English

The sharing community for [bot-avatar](https://github.com/Jaciezyt/bot-avatar) characters. Avatar packs made in the Maker can be published here; others browse them, like them, and import them into their own playground in one click. A single Cloudflare Worker (Hono + D1) serves the API under `/api` and the front end's static files, so everything is same-origin. R2 is not used, because a pack is only a few hundred KB.

**Local development:** `pnpm install`, copy `.dev.vars.example` to `.dev.vars` and fill it in, run `pnpm db:migrate:local`, then `pnpm dev` (http://localhost:8787). Without an OAuth app, set `DEV_LOGIN=1` and sign in with `POST /api/dev/login {"login":"alice"}`. This is for local use only; never set it in production. `pnpm typecheck` and `pnpm test` run the type checker and the Vitest suite. The suite runs inside workerd against a real D1 database with the migrations applied.

**GitHub OAuth App:** set the authorization callback URL to `https://<your domain>/api/auth/callback`. For local development, use a separate app with `http://localhost:8787/api/auth/callback`. No scopes are requested. The access token is used once to read the profile and is never stored.

**Secrets and vars:** set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `SESSION_SECRET` (32+ random bytes) with `wrangler secret put`. The vars are:
- `ADMIN_GITHUB_IDS`: comma-separated immutable numeric GitHub user IDs with admin rights.
- `PLAYGROUND_ORIGINS`: origins allowed to fetch packs cross-origin.
- `APP_ORIGINS` (optional): extra origins allowed to make write requests, e.g. a Vite dev server.
- `DEV_LOGIN`: local only.

To deploy, run `wrangler d1 create bot-avatar-gallery`, put the database id into `wrangler.jsonc`, then run `pnpm db:migrate:remote` and `pnpm deploy`.

**Sessions:** a stateless HMAC-signed cookie (`HttpOnly; Secure; SameSite=Lax`, 30 days) carries the user id and an expiry. Every request already reads the user row, so a sessions table would only add reads, writes and cleanup. The trade-off is that a single session cannot be revoked early; rotating `SESSION_SECRET` signs everyone out. The OAuth `state` lives in a short-lived signed cookie, and post-login redirects are limited to same-site paths.

**CSRF:** writes must carry a same-site `Origin`, or `Sec-Fetch-Site: same-origin`.

**Packs:** packs are validated on the server (rules in `src/shared/validate.ts`):
- at most 1 MB;
- `format`, `version`, `rig` and `layers.face` must be present and valid;
- each layer must be a base64 WebP, PNG or JPEG data URL whose bytes match the declared type, so remote URLs and SVG are rejected.

List queries read only metadata columns and use keyset pagination over indexes that cover both the filter and the sort order. D1 bills by rows scanned, so each page scans about `limit` rows. Thumbnails are served from their own cacheable endpoint.

See the API table above. Types are in `src/shared/types.ts`, and errors are `{ "error": { "code", "message" } }`.
