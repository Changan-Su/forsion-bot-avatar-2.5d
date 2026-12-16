import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { parseArgs, stripVTControlCharacters } from 'node:util';
import { checkDatabaseBinding, checkId, gallery, productionConfig } from './production-config.mjs';

const directory = fileURLToPath(new URL('../', import.meta.url));
const migrationsPath = fileURLToPath(new URL('../migrations/', import.meta.url));
const distPath = fileURLToPath(new URL('../dist', import.meta.url));
const secrets = ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'SESSION_SECRET', 'ADMIN_GITHUB_IDS'];

function parseList(output, command) {
  const rows = JSON.parse(output);
  if (!Array.isArray(rows) || rows.some(row => !row?.name || typeof row.name !== 'string')) {
    throw new Error(`无法识别 wrangler ${command} 的返回值，已停止。`);
  }
  return rows;
}

export function findDatabase(output) {
  const matches = parseList(output, 'd1 list').filter(db => db.name === gallery);
  if (matches.length > 1) throw new Error('找到多个同名 D1，请核对 Cloudflare 账号。');
  return matches.length ? checkId(matches[0].uuid) : null;
}

// Match the Gallery binding's default flat migrations/*.sql layout.
function migrationSnapshot(directory) {
  const files = readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile() && !entry.name.startsWith('.') && entry.name.endsWith('.sql'))
    .map(entry => entry.name).sort();
  return fileSnapshot(directory, files);
}

function fileSnapshot(directory, files) {
  return JSON.stringify(files.map(name => [
    name, createHash('sha256').update(readFileSync(join(directory, name))).digest('hex'),
  ]));
}

// Include nested chunks and public files. Never follow links outside the build.
function distSnapshot(directory) {
  if (!lstatSync(directory).isDirectory()) throw new Error('dist 必须是实际目录，未部署 Gallery。');
  const files = [];
  for (const entry of readdirSync(directory, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    if (!entry.isFile()) throw new Error('dist 包含非常规文件，未部署 Gallery。');
    files.push(relative(directory, join(entry.parentPath, entry.name)));
  }
  if (!files.includes('index.html')) throw new Error('dist 缺少 index.html，未部署 Gallery。');
  return fileSnapshot(directory, files.sort());
}

// Wrangler 4.173.1 bundles ci-info 4.4.0. Its confirmation fallback accepts
// DNS changes even on a PTY. Keep vendor markers in sync when upgrading Wrangler.
const ciMarkers = `
  BUILD_ID BUILD_NUMBER CI CI_APP_ID CI_BUILD_ID CI_BUILD_NUMBER CI_NAME CONTINUOUS_INTEGRATION RUN_ID
  AGOLA_GIT_REF ALPIC_HOST AC_APPCIRCLE APPVEYOR CODEBUILD_BUILD_ARN TF_BUILD bamboo_planKey BITBUCKET_COMMIT
  BITRISE_IO BUDDY_WORKSPACE_ID BUILDKITE CIRCLECI CIRRUS_CI CF_PAGES WORKERS_CI CF_BUILD_ID CM_BUILD_ID
  DRONE DSARI EARTHLY_CI EAS_BUILD GERRIT_PROJECT GITEA_ACTIONS GITHUB_ACTIONS GITLAB_CI GO_PIPELINE_LABEL
  BUILDER_OUTPUT HARNESS_BUILD_ID HUDSON_URL LAYERCI MAGNUM NETLIFY NEVERCODE PROW_JOB_ID RELEASE_BUILD_ID
  RENDER SAILCI SCREWDRIVER SEMAPHORE STRIDER TEAMCITY_VERSION TRAVIS VELA NOW_BUILDER VERCEL
  APPCENTER_BUILD_ID CI_XCODE_PROJECT XCS
`.trim().split(/\s+/);

function isCI(env) {
  return env.CI !== 'false' &&
    (ciMarkers.some(key => env[key]) || env.NODE?.includes('/app/.heroku/node/bin/node'));
}

export function adminIds(value) {
  if (!value.trim()) return '';
  const ids = value.split(',').map(id => id.trim());
  if (ids.some(id => !/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) <= 0)) {
    throw new Error('ADMIN_GITHUB_IDS 必须是逗号分隔的正整数。');
  }
  return ids.join(',');
}

async function prompt(label, hidden = false) {
  if (!process.stdin.isTTY) throw new Error('需要交互式终端，或使用 --yes 并通过环境变量提供密钥。');
  const output = hidden ? new Writable({ write(_data, _encoding, done) { done(); } }) : process.stdout;
  const rl = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  const cancel = new AbortController();
  rl.once('close', () => cancel.abort());
  rl.once('SIGINT', () => rl.close());
  try {
    if (hidden) process.stdout.write(label);
    return await rl.question(hidden ? '' : label, { signal: cancel.signal });
  } finally {
    rl.close();
    if (hidden) process.stdout.write('\n');
  }
}

function printPlan({ force, deploy, yes, action }) {
  if (action !== 'provision') {
    console.log(`离线预演：${action}。不读取配置、不执行命令或改动文件。`);
    return;
  }
  console.log(`离线预演，不执行命令或改动文件。从 wrangler.jsonc 生成临时生产配置，固定 --env=""。
${yes ? '跳过写入确认。' : '每次写入前需要确认。'}${yes && deploy ? '部署时 Wrangler 可自动覆盖冲突的域名绑定和 DNS 记录。' : ''}
1. wrangler whoami --json 核对账号
2. wrangler d1 list --json，已绑定的库必须名称和 ID 均匹配。仅首次无绑定时复用或创建（wrangler d1 create ${gallery}），保存至 .d1.local.json
3. 已有库先核对 Time Travel 恢复点，wrangler d1 migrations list ${gallery} --remote
   再次列出远端待执行项，与确认清单及本地 SQL 复核一致后才 wrangler d1 migrations apply ${gallery} --remote
4. wrangler secret list，${force ? '覆盖已有项（未提供 SESSION_SECRET 时将重新生成并使原会话失效）' : '跳过已有项'}，校验后依次用 stdin 执行 wrangler secret put
   ${secrets.join('、')}
5. ${deploy ? 'pnpm build && wrangler deploy（部署前复核 dist 文件清单和内容）' : '不部署'}`);
}

const manual = `人工核对
- Cloudflare 的 bot-avatar.com zone 必须与 Worker 在同一个账号。
- 在 GitHub 创建或核对生产 OAuth App，主页 https://gallery.bot-avatar.com/
  回调 https://gallery.bot-avatar.com/api/auth/callback
  条款 https://gallery.bot-avatar.com/terms
  隐私 https://gallery.bot-avatar.com/privacy`;

export async function provision(options, io = {}) {
  const action = options.action ?? 'provision';
  const recovery = action === 'rollback' || action === 'restore';
  if (!['provision', 'deploy', 'migrate', 'import', 'info', 'list', 'rollback', 'restore'].includes(action) ||
      (action !== 'provision' && (options.force || options.deploy)) || (recovery && options.yes)) {
    throw new Error('无效的生产操作或参数，请核对 README。');
  }
  options = { ...options, action, recovery, deploy: action === 'deploy' || options.deploy };
  if (options['dry-run']) return printPlan(options);

  async function execute() {
    const config = productionConfig({ cwd: io.cwd ?? directory, git: io.git });
    try {
      if (action === 'import') {
        config.importLegacy();
        console.log('旧绑定已保存到 .d1.local.json，模板已核对并恢复占位。');
        return;
      }
      config.requireTemplate();
      if (!config.id && action !== 'provision') throw new Error('未绑定生产 D1，请先运行 pnpm provision。');
      await runProduction(options, config, io);
    } finally {
      config.cleanup();
    }
  }

  // Time Travel info must also work while provision waits for the backup bookmark.
  if (action === 'info') return execute();
  const lock = io.lock ?? new URL('../.wrangler/provision.lock', import.meta.url);
  mkdirSync(new URL('.', lock), { recursive: true });
  try {
    mkdirSync(lock);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Error('开通锁已存在。请确认没有其他生产操作，再按 README 处理遗留锁。');
  }
  try {
    await execute();
  } finally {
    rmdirSync(lock);
  }
}

async function runProduction(options, config, {
  env = process.env, spawn = spawnSync, ask = prompt, cwd = directory,
  interactive = process.stdin.isTTY && process.stdout.isTTY,
  migrations = migrationsPath, dist = distPath,
}) {
  const { action, recovery } = options;
  if (recovery && (!interactive || isCI(env))) throw new Error('恢复需要非 CI 环境的交互式终端。');
  if (options.deploy && !options.yes && (!interactive || isCI(env))) {
    throw new Error('部署需要非 CI 环境的交互式终端以确认域名和 DNS 冲突，请勿重定向输入或输出。');
  }
  if (options.deploy && options.yes) {
    console.warn('警告：--yes 将允许 Wrangler 自动覆盖冲突的域名绑定和 DNS 记录。');
  }
  const childEnv = { ...env, WRANGLER_WRITE_LOGS: 'false', WRANGLER_LOG_SANITIZE: 'true',
    WRANGLER_LOG: 'log', WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1' };
  for (const key of [...secrets, 'CLOUDFLARE_ENV', 'WRANGLER_CI_OVERRIDE_NAME']) delete childEnv[key];

  async function confirm(action) {
    if (options.yes) return;
    if (!/^y(es)?$/i.test((await ask(`${action}？[y/N] `)).trim())) throw new Error('已取消，停止后续操作。');
  }

  // Pin the checked config across prompts. Wrangler prioritizes account_id over the environment.
  const { accountId: configuredAccount, database, assets } = config;
  if (options.deploy && !['./dist', 'dist'].includes(assets?.directory)) {
    throw new Error('请核对 assets.directory，开通脚本仅部署 dist 目录。');
  }
  if ((database.migrations_dir ?? 'migrations') !== 'migrations' || database.migrations_pattern !== undefined) {
    throw new Error('请核对 DB 迁移路径，开通脚本只检查 migrations/*.sql。');
  }
  const initialMigrations = migrationSnapshot(migrations);

  function report(output) {
    // Keep the migration table and version/bookmark information, never echo the binding.
    if (!output) return;
    const masked = output.replaceAll(new RegExp(config.id, 'gi'), '[已隐藏]');
    console.log(masked.replaceAll(childEnv.CLOUDFLARE_ACCOUNT_ID, '[已隐藏]'));
  }

  function run(command, input, extra = []) {
    config.verify();
    const [bin, ...args] = command.split(' ');
    if (bin === 'wrangler') {
      // Bypass .wrangler/deploy/config.json and explicitly select the top-level environment.
      args.push(...extra, '--config', config.path, '--env', '', '--env-file', 'scripts/wrangler-empty.env');
      if (args[0] === 'secret' || args[0] === 'deploy' || args[0] === 'rollback') args.push('--name', gallery);
    }
    const tty = (command === 'wrangler deploy' && !options.yes) || extra.length > 0;
    const stdio = tty ? 'inherit' : 'pipe';
    console.log(`> ${command}`);
    const { status, stdout, stderr } = spawn(bin, args, {
      cwd, env: childEnv, input, encoding: 'utf8', stdio,
    });
    config.verify();
    if (status !== 0) {
      if (args[0] === 'whoami') throw new Error('无法确认登录，请运行 pnpm exec wrangler login 后重试。');
      // Wrangler can create a draft on the first secret put. Never treat other list errors as an empty list.
      if (command === 'wrangler secret list' &&
          /Worker "bot-avatar-gallery" not found\./.test(stripVTControlCharacters(stderr + stdout))) {
        console.log('首次写入密钥时 Wrangler 将创建占位 Worker。');
        return '[]';
      }
      // Child diagnostics may contain credentials or binding IDs.
      throw new Error(`${command} 失败，请检查命令、账号与权限。`);
    }
    return input === undefined && stdout ? stripVTControlCharacters(stdout).trim() : '';
  }

  const user = JSON.parse(run('wrangler whoami --json'));
  if (!user.loggedIn) throw new Error('请先运行 pnpm exec wrangler login。');
  const accounts = user.accounts ?? [];
  const accountId = env.CLOUDFLARE_ACCOUNT_ID || (accounts.length === 1 && accounts[0].id);
  if (!accountId || !accounts.some(account => account.id === accountId)) {
    throw new Error('请用 CLOUDFLARE_ACCOUNT_ID 指定有权访问目标 zone 的账号。');
  }
  if (configuredAccount !== undefined && configuredAccount !== accountId) {
    throw new Error('wrangler.jsonc 的 account_id 与选定账号不一致，请核对 CLOUDFLARE_ACCOUNT_ID。');
  }
  childEnv.CLOUDFLARE_ACCOUNT_ID = accountId;
  console.log(`已核对目标账号，Worker 和 D1 均为 ${gallery}。`);

  const lookup = () => findDatabase(run('wrangler d1 list --json'));
  let id = lookup();
  if (config.id) checkDatabaseBinding(config.id, id);
  if (!id) {
    await confirm(`创建 D1 ${gallery}`);
    run(`wrangler d1 create ${gallery} --update-config=false`);
    id = lookup();
    if (!id) throw new Error('创建后暂未查到 D1，请稍后重新运行。');
  } else {
    console.log('复用同名 D1。如有数据，请先确认 D1 Time Travel 恢复窗口并记录迁移前书签。');
  }
  config.bind(id);
  if (action === 'info') return report(run(`wrangler d1 time-travel info ${gallery}`));
  if (recovery) {
    const rollback = action === 'rollback';
    const value = (await ask(rollback ? '上一稳定 Worker 版本 ID > ' : '迁移前 D1 书签 > ')).trim();
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(value)) throw new Error('版本 ID 或书签格式无效。');
    await confirm(rollback ? '已核对兼容性，回滚 Worker' : '已保存当前书签，确认整库回退并丢弃后续写入');
    if (rollback) return report(run('wrangler rollback', undefined, [value]));
    return report(run(`wrangler d1 time-travel restore ${gallery}`, undefined, ['--bookmark', value]));
  }

  if (action !== 'deploy') {
    await migrate();
    if (action !== 'provision') return;
    await configureSecrets();
  }

  if (options.deploy) {
    report(run('pnpm build'));
    const built = distSnapshot(dist);
    await confirm('部署 Gallery 到 gallery.bot-avatar.com');
    if (migrationSnapshot(migrations) !== initialMigrations) {
      throw new Error('迁移文件清单或 SQL 内容已变化，未部署 Gallery。请重新运行并核对待执行项。');
    }
    if (distSnapshot(dist) !== built) {
      throw new Error('dist 文件清单或内容已变化，未部署 Gallery。请停止其他构建后重新运行。');
    }
    report(run('wrangler deploy'));
  } else {
    console.log('未部署 Gallery。准备好后运行 pnpm run deploy。');
  }

  async function migrate() {
    // Even "list" runs CREATE TABLE IF NOT EXISTS for the migration ledger.
    await confirm('列出远端迁移（可能初始化 d1_migrations 表）');
    const listMigrations = () => run(`wrangler d1 migrations list ${gallery} --remote`);
    const pending = listMigrations();
    report(pending);
    if (action === 'list') return;
    // Compare the displayed table, excluding Wrangler's version and update banner.
    const pendingTable = output => output.match(/Migrations to be applied:[\s\S]*$/i)?.[0];
    const reviewed = pendingTable(pending);
    if (reviewed) {
      await confirm('已核对恢复点，复查并应用以上远端迁移');
      if (pendingTable(listMigrations()) !== reviewed) {
        throw new Error('远端待执行迁移清单已变化，未执行迁移。请重新运行并核对待执行项。');
      }
      if (migrationSnapshot(migrations) !== initialMigrations) {
        throw new Error('迁移文件清单或 SQL 内容已变化，未执行迁移。请重新运行并核对待执行项。');
      }
      const applied = run(`wrangler d1 migrations apply ${gallery} --remote --force`);
      report(applied);
      // Wrangler 4.173.1 can report failed SQL in the status table and still exit 0.
      const remaining = listMigrations();
      report(remaining);
      if (applied.includes('❌')) {
        throw new Error('Wrangler 报告迁移失败，请检查迁移结果。已停止设置密钥和部署。');
      }
      if (pendingTable(remaining) || !/No migrations to apply/i.test(remaining)) {
        throw new Error('无法确认远端迁移已全部完成，请核对待执行项。已停止设置密钥和部署。');
      }
    } else if (!/No migrations to apply/i.test(pending)) {
      throw new Error('无法识别迁移状态，已停止。');
    }
  }

  async function configureSecrets() {
    const listSecrets = () => new Set(parseList(run('wrangler secret list'), 'secret list').map(row => row.name));
    const existing = listSecrets();
    // Validate the entire input before any secret put can change the live Worker.
    const values = new Map();
    for (const key of secrets) {
      if (existing.has(key) && !options.force) {
        console.log(`已存在，跳过 ${key}`);
        continue;
      }
      let value = env[key];
      if (key === 'SESSION_SECRET') {
        value ||= randomBytes(32).toString('base64');
        if (value.trimEnd().length < 16) throw new Error('SESSION_SECRET 至少需要 16 个字符。');
        if (existing.has(key)) console.warn('警告：轮换 SESSION_SECRET 会让原有登录会话失效。');
      } else if (!value && (key !== 'ADMIN_GITHUB_IDS' || process.stdin.isTTY)) {
        value = await ask(`${key}（输入不回显）> `, true);
      }
      if (key === 'ADMIN_GITHUB_IDS') {
        value = adminIds(value ?? '');
        if (!value) {
          console.warn('警告：ADMIN_GITHUB_IDS 为空，跳过写入。没有管理员将无人能审核！');
          continue;
        }
      }
      if (!value.trim()) throw new Error(`${key} 不能为空。`);
      values.set(key, value);
    }

    for (const [key, value] of values) {
      const wasPresent = existing.has(key);
      await confirm(`${wasPresent ? '覆盖' : '写入'} ${key}（可能立即更新线上 Worker）`);
      // Another checkout or the dashboard may have added a secret while we waited.
      if (listSecrets().has(key) && (!options.force || !wasPresent)) {
        console.log(`确认期间已存在，跳过 ${key}`);
        continue;
      }
      run(`wrangler secret put ${key}`, value);
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: {
      'dry-run': { type: 'boolean' }, yes: { type: 'boolean' },
      force: { type: 'boolean' }, deploy: { type: 'boolean' },
    } });
    if (positionals.length > 1) throw new Error('请只指定一个生产操作。');
    await provision({ ...values, action: positionals[0] });
  } catch (error) {
    if (error instanceof SyntaxError) console.error('无法解析配置或 Wrangler 输出。');
    else console.error(error.code?.startsWith('ERR_PARSE_ARGS') ? '用法：pnpm provision [--dry-run] [--yes] [--force] [--deploy]' : error.message);
    process.exitCode = 1;
  } finally {
    if (!process.argv[2] || process.argv[2].startsWith('-')) console.log(manual);
  }
}
