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
├── scripts/provision.mjs  开通、远程迁移、部署与恢复
├── scripts/production-config.mjs  本地 D1 绑定、临时配置和离线导入
├── web/                   Vue 3 + Vite SPA 前端（复用 @bot-avatar/ui 与 @bot-avatar/core）
├── migrations/            D1 迁移（0001_init.sql、0002_security_hardening.sql、0003_avatar_origin_tags.sql）
├── dist/                  前端构建产物（由 pnpm build 生成，已 git-ignore）
└── test/                  Vitest（workerd + 真实 D1 + SPA + 前端单测）
```

## 本地开发

需要 Node 22.19+ 和 pnpm。以下开发命令在仓库根目录执行。

```sh
# 在仓库根目录
pnpm install
cp -n apps/gallery/.dev.vars.example apps/gallery/.dev.vars  # 填写本地 SESSION_SECRET，保留已有配置
pnpm build:gallery                                        # wrangler dev 需要 dist/
pnpm --filter bot-avatar-gallery db:migrate:local          # = wrangler d1 migrations apply bot-avatar-gallery --local
pnpm dev:gallery                                           # 默认 http://localhost:8787
```

请用 `pnpm dev:gallery`（或在子目录运行 `pnpm dev`）启动 Worker。脚本传入 `wrangler dev --infer-origin-from-routes=false`，保留浏览器请求的本地主机和端口。直接执行 `wrangler dev` 会从生产路由推断域名，导致回环登录被拒绝、OAuth 回调指向生产站点。

若需要前端热更新（HMR），另开一个终端运行：

```sh
pnpm dev:gallery:web   # Vite dev server（http://localhost:5174），自动代理 /api 到 127.0.0.1:8787
```

示例已配置 5174 的写请求和 5173 的 pack 读取。已有 `apps/gallery/.dev.vars` 的开发者请核对这两行，修改后重启 Wrangler。

```dotenv
APP_ORIGINS=http://localhost:5174,http://127.0.0.1:5174
PLAYGROUND_ORIGINS=https://bot-avatar.com,http://localhost:5173,http://127.0.0.1:5173
```

本机双向联调时，给两站分别指定对方的地址。用下面的命令构建并启动 Gallery，再在另一个终端启动 Playground。

```sh
VITE_PLAYGROUND_ORIGIN=http://localhost:5173 pnpm build:gallery
pnpm dev:gallery

# 另一个终端
VITE_GALLERY_ORIGIN=http://localhost:8787 pnpm dev
```

从 8787 的公开作品详情点击导入，确认 5173 的 Playground 显示预览。也可在网络面板检查 pack 请求返回 200 且 `Access-Control-Allow-Origin` 与请求来源相同。使用 5174 的热更新页面时，把 `VITE_GALLERY_ORIGIN` 中的 8787 改为 5174，并在启动 Gallery 的 Vite 服务时同样传入 `VITE_PLAYGROUND_ORIGIN`。

本地 D1 数据存放在 `apps/gallery/.wrangler/state/`（已 git-ignore）。`preview_database_id` 固定为原全零 ID，供本地迁移和开发服务器使用。开发、本地迁移、类型生成和测试继续读 `wrangler.jsonc` 的全零模板。生产配置独立生成，不改变本地数据库。

没有配置 GitHub OAuth App 时，可以在 `apps/gallery/.dev.vars` 里设置 `DEV_LOGIN=1`，然后用 5174 热更新页面顶栏的「开发登录」按钮（构建版不显示）或 `curl` 直接登录任意用户名（**仅在 `localhost`/`127.0.0.1` 回环主机生效，生产环境切勿设置**）：

```sh
curl -c cookies.txt -H 'Origin: http://localhost:8787' -H 'content-type: application/json' \
  -d '{"login":"alice"}' http://localhost:8787/api/dev/login
```

返回的 `githubId` 可直接填入 `ADMIN_GITHUB_IDS` 用于本地测试 `/admin` 审核后台。

其他常用命令（仓库根目录）：

```sh
pnpm typecheck          # 检查 @bot-avatar/ui、playground 和 gallery（含 Worker 与 web）
pnpm build:gallery      # 构建前端到 apps/gallery/dist
pnpm test:gallery       # 先构建前端，再跑开通脚本、workerd 后端/SPA 和 web 前端测试
```

## 配置

### 1. GitHub OAuth App

在 GitHub → Settings → Developer settings → OAuth Apps → New OAuth App 创建应用：

| 字段 | 值 |
| --- | --- |
| Homepage URL | `https://gallery.bot-avatar.com/` |
| Authorization callback URL | `https://gallery.bot-avatar.com/api/auth/callback` |

若 OAuth 平台审核或应用简介需填写法律条款地址，本站内置公开页面：
- **服务条款（Terms of Service）**：`https://gallery.bot-avatar.com/terms`（旧路径 `/rules` 自动重定向至此）
- **隐私政策（Privacy Policy）**：`https://gallery.bot-avatar.com/privacy`

本地开发建议**另建一个** OAuth App，回调地址填 `http://localhost:8787/api/auth/callback`（GitHub 一个 OAuth App 只能填一个回调地址）。

只申请公开资料权限（scope 为空）。登录时用 access token 读一次 `GET /user`，之后不保存 token。

### 2. 变量与 secrets

| 名称 | 类型 | 说明 |
| --- | --- | --- |
| `GITHUB_CLIENT_ID` | secret | OAuth App 的 Client ID |
| `GITHUB_CLIENT_SECRET` | secret | OAuth App 的 Client secret |
| `SESSION_SECRET` | secret | 签名 cookie 的密钥，至少 16 个字符，建议 `openssl rand -base64 32` |
| `ADMIN_GITHUB_IDS` | var 或 secret | 管理员的不可变 GitHub 数字用户 ID，逗号分隔（可通过 `https://api.github.com/users/<login>` 查看 `id`） |
| `PLAYGROUND_ORIGINS` | var | 允许跨域读取 pack 的源（bot-avatar playground），逗号分隔。生产只允许 `https://bot-avatar.com` |
| `APP_ORIGINS` | var（可选） | 除站点自身外，允许发起写请求的源。只在前端由另一个端口的 Vite dev server 代理 `/api` 时需要 |
| `DEV_LOGIN` | 仅本地 | `1` 时仅在 `localhost`/`127.0.0.1` 回环主机上开启 `POST /api/dev/login`。**生产环境不要设置** |
| `RATE_LIMIT_PUBLISH` / `_EDIT` / `_REPORT` / `_LIKE` / `_LOGIN` | var（可选） | 覆盖默认固定窗口限流阈值（正整数） |
| `AVATAR_DAILY_QUOTA` / `AVATAR_TOTAL_QUOTA` | var（可选） | 覆盖单用户 24 小时发布上限（默认 10）与账号总角色数上限（默认 50） |

本地凭据放在被忽略的 `apps/gallery/.dev.vars` 中。生产开通脚本把前四项都写成 Worker secret。保持 `wrangler.jsonc` 的 `vars` 中没有同名项，特别是 `ADMIN_GITHUB_IDS`。生产保持 `APP_ORIGINS` 未设置，仅允许同源写入。

### 3. 前端构建变量

Gallery 主页为 `https://gallery.bot-avatar.com`，Playground 为 `https://bot-avatar.com`。Vite 在构建时把下列公开值写入浏览器代码。用环境变量传给 `pnpm build` 或 `pnpm provision --deploy`，不要在其中放密钥。

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `VITE_PLAYGROUND_ORIGIN` | `https://bot-avatar.com` | Gallery 的导入目标，也信任该源发来的 Maker 消息 |
| `VITE_PLAYGROUND_ORIGINS` | 空 | 额外信任的 Maker 来源，以逗号分隔。Gallery 的 Vite 开发服务器还自动信任两个 5173 回环来源 |
| `VITE_GALLERY_ORIGIN`（在 Playground 构建时设置） | `https://gallery.bot-avatar.com` | Maker 打开的发布站点和 Playground 信任的 pack 来源 |

前端消息来源和 Worker 的 pack 跨域读取白名单 `PLAYGROUND_ORIGINS` 分开配置。改域名时同步检查这两处、另一站的构建值、Worker 自定义域和 OAuth 回调，重新构建并发布受影响的站点。

## 生产上线

Gallery 使用独立 Worker `bot-avatar-gallery`，通过自定义域 `gallery.bot-avatar.com` 同源提供 SPA 和 API。角色包和缩略图都存入同名 D1，**不使用 R2**。根目录的 Playground 发布流程不部署 Gallery。

### 本地生产绑定与旧配置迁移

以下命令均在 `apps/gallery/` 中执行。仓库的 `wrangler.jsonc` 始终保留全零占位。每个工作树只在 Git 忽略的 `.d1.local.json` 保存生产 `database_id`。请安全备份此文件，不要加入版本控制或贴入日志。换工作树时，可在核对账号和发布记录后安全转移这份文件，或在确认目标账号无误后通过开通流程重新绑定已有库。不要在本地文件里添加其他配置或密钥。

**旧版开通后若只有模板的生产 ID 被改动**，先在保有该改动的工作树离线导入一次。新工作树使用全零模板时跳过此步。

```sh
pnpm db:import
git diff --quiet -- wrangler.jsonc
git check-ignore -- .d1.local.json
git ls-files -- .d1.local.json       # 应无输出
```

导入无需登录，不运行 Wrangler。脚本要求模板的 HEAD 与索引一致，且工作树仅有唯一 DB 的非零生产 ID 差异。它先独占保存绑定或复用相同值，回读后逐字节验证能否重建原文件，再次检查模板、索引和本地文件，最后只将生产 ID 写回全零，不暂存。若与已有绑定冲突、有其他编辑、文件被跟踪、忽略规则失效或发现链接，请保留原件，核对后再试。若中途停止，保留已写入的本地绑定，不要清空旧 ID 或整文件还原。

每次生产操作都核对当前模板和 Git 忽略状态，并为已核实的同名 D1 在模板同目录独占创建 `.wrangler-prod-*.jsonc`。新建文件权限为 `0600`。临时配置仅替换 DB 生产 ID，自动继承最新路由、静态资源、变量和其他绑定。命令结束或报错时清理本次临时文件。强制中止后，确认没有生产命令在运行再清理残留临时文件，保留 `.d1.local.json`。不要用裸 `wrangler deploy` 或默认配置执行远程数据库操作。

### 一键开通

在仓库根目录安装依赖后，进入 `apps/gallery/`。下面是可分别选用的命令。

```sh
cd apps/gallery
pnpm provision --dry-run --deploy  # 离线查看计划，无需登录，不执行 CLI 或改文件
pnpm provision                     # 逐步确认，开通资源，默认不发布应用代码
pnpm provision --deploy            # 开通后构建 dist，再确认部署
```

- 生产脚本显式指定 `--config`（账号和库发现使用模板，操作目标资源使用临时配置）和顶层环境 `--env=""`，忽略 `CLOUDFLARE_ENV`、`WRANGLER_CI_OVERRIDE_NAME` 和 `.wrangler/deploy/config.json` 的重定向。密钥与部署的目标固定为 `bot-avatar-gallery`。
- 默认部署需要非 CI 环境的交互式终端。请保留标准输入和输出，逐项核对 Wrangler 的域名绑定和 DNS 冲突提示。CI 即使提供终端也可能自动接受冲突，因此在 CI 中未传 `--yes` 的 `--deploy` 会在开通前停止。
- `--yes` 跳过写入确认。**与 `--deploy` 同用时，Wrangler 可自动覆盖已有域名绑定和冲突的 DNS 记录。** 仅在已经核对账号、DNS、迁移和恢复点时使用。缺少的凭据仍需提供，无终端时请通过安全的环境变量注入。
- 脚本用 `wrangler secret list` 检查上表前四项，默认跳过已存在的项。优先读同名环境变量，缺少 OAuth 凭据和管理员 ID 会提示无回显输入。若未提供 `SESSION_SECRET`，需要写入时自动生成 32 字节随机值。值仅经 stdin 传给 `wrangler secret put`，不要把生产密钥放入命令行、配置文件或 `.dev.vars`。
- 脚本先收集并校验本次要写入的全部密钥，再逐项写入。`ADMIN_GITHUB_IDS` 只接受逗号分隔的正整数，格式错误会在写入任何密钥前中止。留空会警告并跳过该项，保留已有值。**没有管理员将无人能审核，请在开放投稿前补齐并验证。**
- `--force` 允许覆盖所有已有密钥。未提供原 `SESSION_SECRET` 时会重新生成，导致已有会话失效。首次写密钥时 Wrangler 可能创建占位 Worker，修改密钥也可能立即更新现有线上版本。即使未传 `--deploy`，也应先记录当前版本。
- 开通、部署、远程迁移、导入与恢复在工作树内共用一把锁。查询 Time Travel 书签的 `pnpm db:info` 可并行运行。脚本在每次确认后、写入前重新查询密钥，跳过确认期间新增的项。Wrangler 的查询与写入分两次执行，请避免同时从其他工作区、CI 或控制台改动同一 Worker 的密钥。
- 正常结束、取消或报错都会释放锁。如果进程被强制终止，确认当前工作区已无生产操作后，可在 `apps/gallery/` 执行 `rmdir .wrangler/provision.lock` 清理遗留的空锁目录。
- 回答否或命令失败会中止后续步骤，已完成的操作保留。处理问题后可直接重跑，通常无需 `--force`。

### 上线顺序

1. 确认 `bot-avatar.com` 所在 zone 与 Worker 在同一 Cloudflare 账号下。检查 `gallery` 的 DNS 冲突、TLS 和别名策略。按上表手动创建独立的生产 GitHub OAuth App，准备凭据和审核员的数字 ID，核对条款、隐私和审核流程。
2. 选定发布提交，确认 CI 通过。在仓库根目录执行 `pnpm install --frozen-lockfile`、`pnpm --dir apps/gallery typecheck` 和 `pnpm --dir apps/gallery test`。确认生产构建变量无本地覆盖，线上未配置 `DEV_LOGIN`。
3. 进入 `apps/gallery/`，用 `pnpm exec wrangler login` 登录。先核对 `whoami` 列出的账号与 `bot-avatar.com` 所在 zone 的账号 ID，把下方占位符替换为核对过的 ID 并导出。如果 `wrangler.jsonc` 中的 `account_id` 与它不一致，停止操作。已有 Worker 时再列出部署，记录生产账号 ID 和当前稳定的 **Version ID**。

   ```sh
   pnpm exec wrangler whoami --config wrangler.jsonc --env="" --env-file scripts/wrangler-empty.env
   export CLOUDFLARE_ACCOUNT_ID='<已核对的生产账号 ID>'
   pnpm exec wrangler deployments list --config wrangler.jsonc --env="" --env-file scripts/wrangler-empty.env --name bot-avatar-gallery
   ```

4. 运行 `pnpm provision`。仅首次没有本地绑定时，脚本才按名称复用或经确认创建 D1，并把真实 ID 保存到 `.d1.local.json`。已有绑定时，目标账号下的 `bot-avatar-gallery` 必须与该 ID 匹配。查不到同名库或 ID 不符时，脚本会在建库、改绑和迁移前停止，`--force` 和 `--yes` 也不会绕过检查。请核对账号、库名和发布记录，勿清空绑定重试。

   已有库在确认列出迁移前，另开终端进入同一目录，按第 3 步重新核对并导出同一账号 ID，确认恢复窗口并记录迁移前书签。必要时先备份。

   ```sh
   pnpm db:info
   ```

5. `migrations list --remote` 可能初始化迁移记录表。核对待执行项按 `0001_init.sql` → `0002_security_hardening.sql` → `0003_avatar_origin_tags.sql` 排序，注意 0002 会重建举报表。脚本在列出前记录 `migrations/*.sql` 的文件名和 SHA-256 摘要，在应用前复核。若有变化，脚本停止，请重新核对后再运行。Wrangler 执行期间请保持迁移文件不变。迁移完成后脚本逐项设置密钥。开通结束后，可用以下命令复核无待执行项。

   ```sh
   pnpm db:list
   ```

6. 两种发布方式都会先运行 `pnpm build` 生成 `dist/`，再运行 `wrangler deploy` 上传 Worker 和静态资源。**从开始构建到上传完成，请勿在同一工作区同时运行本地联调构建或测试**，这些命令会重写 `dist/`。

   - 第 4 步使用 `pnpm provision --deploy` 时，脚本在构建后记录 `dist/` 下全部文件的相对路径和 SHA-256 摘要，确认后在启动 Wrangler 前复核。如有增删或内容变化，脚本会停止部署。结束其他构建后重新运行即可。成功后无需重复发布。
   - 分步发布时，核对域名和账号，在非 CI 的交互终端执行 **`pnpm run deploy`**。脚本复核绑定、构建产物和 SQL 并确认部署。按需单独构建和发布 Playground。
7. 记录新版本 ID，确认自定义域 DNS 和 HTTPS 正常，完成以下冒烟检查后再对外开放。

### 后续更新

切换到要发布的提交并完成测试，按上线顺序第 3 步核对账号和版本。以下命令都需要已有本地绑定，均不创建数据库或设置密钥。先记录恢复点，再按需迁移和部署。只有应用代码变更时可单独执行最后一条命令。

```sh
pnpm db:info             # 记录 Time Travel 书签
pnpm db:list             # 查询远程待执行迁移，可能初始化记录表
pnpm db:migrate:remote   # 确认清单并应用迁移，不部署
pnpm run deploy          # 构建、复核并发布，不执行迁移
```

### 上线后冒烟检查

- [ ] 打开首页、直达作品详情并刷新，检查 `/terms`、`/privacy`、`/rules` 跳转、未知页面及 API 404。
- [ ] 用真实 GitHub 账号完成授权、取消和退出，检查 HTTPS 会话 Cookie 的 Secure、HttpOnly 和 SameSite，核对 `/api/me` 的管理员标记。确认无开发登录按钮，同源 POST `/api/dev/login` 返回 404。
- [ ] 从 Maker 进入发布页，跨登录保留暂存包，验证原创和同人归属、声明、发布、搜索、编辑、点赞、缩略图和下载。反向导入 Playground 并预览，确认只有生产来源能跨域读取 pack。
- [ ] 用受控测试作品核对举报去重、管理员处理或忽略、隐藏、下架与恢复。下架后匿名新请求应得到缩略图 404、pack 410。封禁与解封、删除留证、限流和配额在隔离环境验证。

### 回滚

先暂停写入，记录故障版本 ID、数据库状态及时间。在 `apps/gallery/` 按[上线顺序](#上线顺序)第 3 步复核身份，重新导出发布时记录的 `CLOUDFLARE_ACCOUNT_ID`。确认 `wrangler.jsonc` 的 `account_id`（如有）和 `.d1.local.json` 的绑定与发布记录一致。恢复命令需要非 CI 交互终端，不接受 `--yes`。换终端后重复核对。若账号、库 ID 或版本记录不匹配，停止恢复。

1. **回滚 Worker**。先检查上个版本对当前表结构的兼容性。若兼容，运行命令并按提示输入上一稳定版本 ID，核对提示中的版本和密钥变化。Worker 回滚不会撤销 D1 迁移。首次部署若无旧版本，保持暂停，修复后重新发布。

   ```sh
   pnpm run rollback
   ```

2. **按需恢复 D1**。先查询并保存恢复前的当前书签，核对恢复窗口和发布时记录的迁移前书签。

   ```sh
   pnpm db:info
   ```

   **恢复会回退整库，目标时间之后的写入可能丢失**。确认影响后，按提示输入迁移前书签并确认恢复，保存返回的恢复信息。

   ```sh
   pnpm db:restore
   ```

3. 让 Worker 版本与恢复后的表结构匹配，检查绑定、迁移记录、用户与作品数量，复测登录、列表、pack 和审核后再恢复写入。排查完成前避免重跑会再次应用问题迁移的开通脚本。

## 安全与审核设计

### 静态页面响应头

Workers 静态资源直接提供首页和 SPA 回退页，因此用 `web/public/_headers` 统一设置 CSP、Referrer-Policy 和 nosniff，`/api/*` 仍由 Worker 单独设置响应头。修改 `web/index.html` 的内联主题脚本后需同步更新 CSP 的 SHA-256，`test/spa.test.ts` 会核对构建结果。内联样式用于组件动态样式和 `bot-avatar` 的 Shadow DOM。页面禁止被嵌入，保留跨源弹窗的 `window.opener` 供 Playground 传递角色包，勿启用隔离两站的 COOP。HSTS 在 Cloudflare 边缘配置。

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
cp -n apps/gallery/.dev.vars.example apps/gallery/.dev.vars  # set a local SESSION_SECRET
pnpm build:gallery
pnpm --filter bot-avatar-gallery db:migrate:local
pnpm dev:gallery        # wrangler dev on http://localhost:8787
pnpm dev:gallery:web    # optional Vite HMR on http://localhost:5174 (set APP_ORIGINS in .dev.vars)
```

Without a GitHub OAuth app, set `DEV_LOGIN=1` in `apps/gallery/.dev.vars` and sign in on `localhost`/`127.0.0.1` via the header's Dev Sign In modal or `POST /api/dev/login {"login":"alice"}` (loopback only; never set in production). Add the returned `githubId` to `ADMIN_GITHUB_IDS` to access `/admin`. Run `pnpm typecheck`, `pnpm build:gallery`, and `pnpm test:gallery` from the repo root to verify the Worker, D1 migrations, SPA fallback, and web unit tests.

**GitHub OAuth App & secrets:** set the Homepage URL to `https://gallery.bot-avatar.com/` and the callback URL to `https://gallery.bot-avatar.com/api/auth/callback` (use a separate OAuth app with `http://localhost:8787/api/auth/callback` for local dev). Public OAuth legal pages are served at `https://gallery.bot-avatar.com/terms` (Terms of Service; legacy `/rules` redirects here) and `https://gallery.bot-avatar.com/privacy` (Privacy Policy), both linked from the global site footer and publish page. No scopes are requested; the access token is used once and never stored. Set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `SESSION_SECRET` (32+ random bytes) via `pnpm provision` in `apps/gallery/`. Other settings include
- `ADMIN_GITHUB_IDS`: comma-separated immutable numeric GitHub user IDs with admin rights.
- `PLAYGROUND_ORIGINS`: origins allowed to fetch packs cross-origin.
- `APP_ORIGINS` (optional): extra origins allowed to send write requests (e.g., Vite dev server).
- `RATE_LIMIT_*`, `AVATAR_DAILY_QUOTA`, `AVATAR_TOTAL_QUOTA` (optional): override default rate limits and quotas.
- `DEV_LOGIN`: local loopback only.

**Deploy** from `apps/gallery/` (first run `pnpm db:import` offline if a previous release left a production ID in the tracked template) with `pnpm provision --dry-run --deploy` for an offline preview, then `pnpm provision --deploy` to reuse or create D1, apply pending migrations, set missing secrets, build `dist/` and deploy. The production binding lives in ignored `.d1.local.json`. Later releases can use `pnpm db:info`, `pnpm db:list`, `pnpm db:migrate:remote` as needed and `pnpm run deploy`. The zone must belong to the same Cloudflare account. Save the previous Worker version and a D1 Time Travel bookmark before changing production. Packs and thumbnails live in D1 only. See the [release checklist](#生产上线) and [rollback steps](#回滚).

**Moderation, rate limits & quotas:**
- Fixed-window D1 rate limits: publish (10/10m), edit (30/10m), report (10/1h), like (60/1m), login (20/1m per IP).
- Per-user publish quotas: 10 avatars per rolling 24 hours, 50 avatars total.
- User bans (`POST /api/admin/users/:id/ban`): admins can ban/unban users from `/admin` (hiding published avatars by default); banned users get 403 on all writes and clear UI notices.
- Evidence preservation: authors cannot edit or delete `hidden`/`removed` avatars or delete avatars with reports; `reports` rows survive deletion; editing increments `content_version` so modified avatars can be re-reported.
- Thumbnails use short `public, max-age=300` + ETag rotation on edit/status changes; non-published items return 404 + `no-store` publicly.
