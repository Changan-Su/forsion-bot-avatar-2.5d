import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { adminIds, findDatabase, provision } from './provision.mjs';
import { updateDatabaseId } from './production-config.mjs';

const name = 'bot-avatar-gallery';
const uuid = randomUUID();
const zero = '00000000-0000-0000-0000-000000000000';
// Keep first-run fixtures independent of an already provisioned checkout.
const config = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8')
  .replace(/"database_id"\s*:\s*"[^"]+"/, `"database_id": "${zero}"`);
const keys = ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'SESSION_SECRET', 'ADMIN_GITHUB_IDS'];

test('Gallery dev keeps the incoming origin when production has a custom domain', () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(scripts.dev, /\bwrangler dev\b.*--infer-origin-from-routes=false(?:\s|$)/);
  const production = JSON.parse(config.replace(/^\s*\/\/.*$/gm, ''));
  assert.deepEqual(production.routes, [{ pattern: 'gallery.bot-avatar.com', custom_domain: true }]);
  assert.equal(production.vars.PLAYGROUND_ORIGINS, 'https://bot-avatar.com');
  assert.doesNotMatch(config, /localhost|127\.0\.0\.1|DEV_LOGIN/);
  for (const key of [...keys, 'DEV_LOGIN']) assert.ok(!(key in production.vars));
});

test('D1 list selects only the exact database name and rejects ambiguous or invalid results', () => {
  const other = { name: name + '-preview', uuid: randomUUID() };
  assert.equal(findDatabase(JSON.stringify([other])), null);
  assert.equal(findDatabase(JSON.stringify([other, { name, uuid }])), uuid);
  for (const bad of [{}, [{}], [{ name, uuid: zero }], [{ name, uuid: [uuid] }], [{ name }], [{ name, uuid }, { name, uuid }]]) {
    assert.throws(() => findDatabase(JSON.stringify(bad)));
  }
  assert.throws(() => findDatabase('request failed'));
});

test('rewriting JSONC preserves comments, URLs, whitespace, trailing commas and other bindings', () => {
  const source = `{
    "name":"${name}", "url":"https://example.org",
    // "database_id":"${zero}"
    "d1_databases":[
      {"binding":"OTHER","database_id":"${randomUUID()}"},
      {"binding":"DB","database_name":"${name}",
        "database_id" /* id */ :  "${zero}",},
    ],
  }`.replaceAll('\n', '\r\n');
  const updated = updateDatabaseId(source, uuid);
  assert.equal(updated, source.replace(`:  "${zero}"`, `:  "${uuid}"`));
  assert.equal(updateDatabaseId(updated, uuid), updated);
  assert.throws(() => updateDatabaseId(source.replace('"DB"', '"OTHER"'), uuid));
  assert.throws(() => updateDatabaseId(source, zero));
});

test('provisioning changes only the production ID and keeps the original local D1 identity', () => {
  const updated = updateDatabaseId(config, uuid);
  assert.equal(updated, config.replace(/"database_id"\s*:\s*"[^"]+"/, `"database_id": "${uuid}"`));
  assert.ok(updated.includes(`"preview_database_id": "${zero}"`));
  assert.throws(() => updateDatabaseId(updated, randomUUID()), /database_id/);
  assert.equal(updateDatabaseId(updated, uuid.toUpperCase()), updated);
});

test('only the Gallery DB placeholder changes when multiple databases use zero', () => {
  const extra = JSON.stringify({ binding: 'OTHER', database_name: 'other', database_id: zero });
  const extend = text => text.replace('"d1_databases": [', `"d1_databases": [${extra},`);
  assert.equal(updateDatabaseId(extend(config), uuid), extend(updateDatabaseId(config, uuid)));
  const duplicate = config.replace('"database_id":', `"database_id": "${uuid}", "database_id":`);
  assert.throws(() => updateDatabaseId(duplicate, uuid), /唯一定位/);
});

test('admin IDs accept blank or a list of positive safe integers', () => {
  assert.equal(adminIds('  '), '');
  assert.equal(adminIds(' 123, 456 '), '123,456');
  for (const bad of ['0', '1,', '1,,2', '-1', '2.1', '1e3', 'abc', '9007199254740992']) {
    assert.throws(() => adminIds(bad), /ADMIN_GITHUB_IDS/);
  }
});

// Real files in an isolated directory, simulated Git index and Wrangler across runs.
function fixture(t) {
  const logs = [];
  for (const level of ['log', 'warn', 'error']) {
    t.mock.method(console, level, (...args) => logs.push(args.join(' ')));
  }
  const base = fileURLToPath(new URL('../.wrangler/', import.meta.url));
  mkdirSync(base, { recursive: true });
  const cwd = mkdtempSync(join(base, 'test-production-'));
  const template = join(cwd, 'wrangler.jsonc');
  const local = join(cwd, '.d1.local.json');
  writeFileSync(template, config);
  t.after(() => {
    try {
      assert.deepEqual(readdirSync(cwd).filter(file => file.startsWith('.wrangler-prod-')), []);
      assert.ok(!logs.join(' ').includes(uuid));
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
  const state = {
    calls: [], prompts: [], puts: new Map(), stdio: new Map(), logs, local, template, temps: new Set(),
    get config() { return readFileSync(template, 'utf8'); },
    set config(text) { writeFileSync(template, text); },
    get binding() { return JSON.parse(readFileSync(local, 'utf8')); },
    set binding(id) { writeFileSync(local, JSON.stringify({ database_id: id })); },
    database: false, pending: true, worker: false,
    accounts: [{ id: 'cf', name: 'Example' }],
  };
  const io = {
    interactive: true,
    lock: new URL(`../.wrangler/test-${randomUUID()}.lock`, import.meta.url),
    dist: fileURLToPath(new URL(`../.wrangler/test-dist-${randomUUID()}`, import.meta.url)),
    env: { GITHUB_CLIENT_ID: randomUUID(), GITHUB_CLIENT_SECRET: randomUUID(), ADMIN_GITHUB_IDS: '987654321' },
    ask(label, hidden) {
      assert.ok(!hidden);
      state.prompts.push(label);
      return 'y';
    },
    cwd,
    git(dir, command, ...args) {
      assert.equal(dir, cwd);
      if (command === 'ls-files') return args.includes('--stage') ? '100644 mock 0\twrangler.jsonc' : '';
      if (command === 'check-ignore') return args.slice(1).join('\n');
      if (command === 'diff') {
        assert.deepEqual(args, ['--cached', '--quiet', 'HEAD', '--', 'wrangler.jsonc']);
        return '';
      }
      if (command === 'show' && args[0] === ':./wrangler.jsonc') return config;
      assert.fail('unexpected git command');
    },
    spawn(bin, args, { env, input, stdio }) {
      if (bin === 'wrangler') {
        const path = args[args.indexOf('--config') + 1];
        if (args[0] === 'whoami' || (args[0] === 'd1' && ['list', 'create'].includes(args[1]))) {
          assert.equal(path, template);
        } else {
          assert.equal(dirname(path), cwd);
          assert.match(basename(path), /^\.wrangler-prod-.*\.jsonc$/);
          assert.equal(statSync(path).mode & 0o777, 0o600);
          assert.equal(readFileSync(path, 'utf8'), updateDatabaseId(state.config, uuid));
          state.temps.add(path);
        }
        const target = ['--config', path, '--env', '',
          '--env-file', 'scripts/wrangler-empty.env'];
        if (['secret', 'deploy', 'rollback'].includes(args[0])) target.push('--name', name);
        assert.deepEqual(args.slice(-target.length), target);
        assert.equal(env.CLOUDFLARE_ENV, undefined);
        assert.equal(env.WRANGLER_CI_OVERRIDE_NAME, undefined);
        args = args.slice(0, -target.length);
      }
      const command = [bin, ...args].join(' ');
      state.calls.push(command);
      state.stdio.set(command, stdio);
      assert.ok(keys.every(key => !(key in env)));
      assert.equal(env.WRANGLER_WRITE_LOGS, 'false');
      const ok = data => ({ status: 0, stdout: typeof data === 'string' ? data : JSON.stringify(data) });
      if (command === 'wrangler whoami --json') return ok({ loggedIn: true, accounts: state.accounts });
      if (command === 'wrangler d1 list --json') return ok(state.database ? [{ name, uuid }] : []);
      if (command.startsWith('wrangler d1 create ')) {
        state.database = true;
        return ok('');
      }
      if (command === `wrangler d1 migrations list ${name} --remote`) {
        return ok(state.pending ? 'Migrations to be applied:\n0001_init.sql' : '✅ No migrations to apply!');
      }
      if (command === `wrangler d1 migrations apply ${name} --remote --force`) {
        state.pending = false;
        return ok('applied');
      }
      if (command === 'wrangler secret list') {
        return state.worker ? ok([...state.puts.keys()].map(name => ({ name })))
          : { status: 1, stderr: `Worker "${name}" not found.`, stdout: '' };
      }
      if (command.startsWith('wrangler secret put ')) {
        if (state.failPut) return { status: 1, stderr: input, stdout: input };
        state.worker = true;
        state.puts.set(args[2], input);
        return ok(input);
      }
      if (command === 'wrangler deploy' && stdio === 'inherit') {
        assert.equal(input, undefined);
        return { status: 0, stdout: null, stderr: null };
      }
      if (command === 'pnpm build') {
        mkdirSync(join(io.dist, 'assets'), { recursive: true });
        t.after(() => rmSync(io.dist, { recursive: true, force: true }));
        writeFileSync(join(io.dist, 'index.html'), '<script src="/assets/index.js"></script>');
        writeFileSync(join(io.dist, 'assets/index.js'), 'https://bot-avatar.com');
        return ok('');
      }
      if (command === 'wrangler deploy') return ok('deployed ' + uuid.toUpperCase());
      if (command === `wrangler d1 time-travel info ${name}`) return ok('bookmark for ' + uuid);
      if (command.startsWith('wrangler rollback ') || command.startsWith('wrangler d1 time-travel restore ')) {
        assert.equal(stdio, 'inherit');
        return ok('');
      }
      assert.fail('unexpected command');
    },
  };
  return { state, io };
}

test('dry run with all flags never spawns, prompts, reads or writes config', async t => {
  const { state, io } = fixture(t);
  await provision({ 'dry-run': true, yes: true, force: true, deploy: true }, {
    ...io, git: assert.fail, get cwd() { assert.fail('dry run must not read config'); }, get lock() { assert.fail('dry run must not touch the lock'); },
  });
  assert.deepEqual(state.calls, []);
  assert.deepEqual(state.prompts, []);
  assert.ok(!existsSync(state.local));
  assert.match(state.logs.join(' '), /pnpm build && wrangler deploy/);
  assert.match(state.logs.join(' '), /跳过写入确认.*DNS/);
  assert.match(state.logs.join(' '), /SESSION_SECRET.*原会话失效/);
});

test('Wrangler always targets the checked top-level config even when the shell selects another Worker', async t => {
  const { state, io } = fixture(t);
  io.env.CLOUDFLARE_ENV = 'preview';
  io.env.WRANGLER_CI_OVERRIDE_NAME = 'other-worker';
  state.config = config.replace('{', '{"env":{"preview":{"name":"other-worker"}},');
  await provision({ deploy: true }, io);
  assert.deepEqual([...state.puts.keys()], keys);
  assert.equal(state.calls.at(-1), 'wrangler deploy');
  assert.ok(state.calls.includes('pnpm build'));
});

test('both deploy paths ignore WRANGLER_CI_OVERRIDE_NAME in the default .env files', async t => {
  const { io } = fixture(t);
  const defaults = { '.env': 'WRANGLER_CI_OVERRIDE_NAME=wrong-worker', '.env.local': 'CLOUDFLARE_ENV=preview' };
  // Wrangler 4.173.1 uses the explicit --env-file list in place of its default files.
  function target(args) {
    const index = args.indexOf('--env-file');
    const files = index < 0 ? Object.keys(defaults) : [args[index + 1]];
    const vars = Object.assign({}, ...files.map(file =>
      parseEnv(defaults[file] ?? readFileSync(new URL('../' + file, import.meta.url), 'utf8'))));
    return vars.WRANGLER_CI_OVERRIDE_NAME ?? args[args.indexOf('--name') + 1];
  }
  assert.equal(target(['--name', name]), 'wrong-worker');
  const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(scripts.deploy, 'node scripts/provision.mjs deploy');
  let deployed;
  const options = {
    ...io, spawn(bin, args, opts) {
      if (bin === 'wrangler' && args[0] === 'deploy') deployed = target(args);
      return io.spawn(bin, args, opts);
    },
  };
  await provision({ deploy: true }, options);
  assert.equal(deployed, name);
  deployed = undefined;
  await provision({ action: 'deploy' }, options);
  assert.equal(deployed, name);
});

test('ambiguous D1 names or bindings stop before any command or config write', async t => {
  const { state, io } = fixture(t);
  for (const [binding, database_name] of [['OTHER', name], ['DB', 'other'], [name, 'other'], ['OTHER', 'DB']]) {
    const extra = { binding, database_name, database_id: randomUUID() };
    state.config = config.replace('"d1_databases": [', `"d1_databases": [${JSON.stringify(extra)},`);
    await assert.rejects(provision({ yes: true, deploy: true }, io), /DB 绑定/);
    assert.deepEqual(state.calls, []);
    assert.ok(!existsSync(state.local));
  }
});

for (const scenario of ['missing', 'renamed', 'same name with another UUID']) {
  test(`a configured D1 that is ${scenario} stops before creation, rebinding or migration`, async t => {
    const { state, io } = fixture(t);
    state.binding = uuid;
    const rows = scenario === 'missing' ? [] : [{ name: 'renamed', uuid }];
    if (scenario === 'same name with another UUID') rows.push({ name, uuid: randomUUID() });
    await assert.rejects(provision({ yes: true, force: true, deploy: true }, {
      ...io, spawn(bin, args, opts) {
        const result = io.spawn(bin, args, opts);
        if (args[0] === 'd1' && args[1] === 'list') result.stdout = JSON.stringify(rows);
        return result;
      },
    }), /database_id/);
    assert.deepEqual(state.calls, ['wrangler whoami --json', 'wrangler d1 list --json']);
    assert.deepEqual(state.binding, { database_id: uuid });
    assert.equal(state.config, config);
    assert.ok(!existsSync(io.lock));
  });
}

test('a different remote migration list after confirmation stops before apply', async t => {
  const { state, io } = fixture(t);
  let confirmed = false;
  io.ask = label => {
    if (label.includes('应用以上远端迁移')) confirmed = true;
    return 'y';
  };
  await assert.rejects(provision({ deploy: true }, {
    ...io, spawn(bin, args, opts) {
      const result = io.spawn(bin, args, opts);
      if (confirmed && args[1] === 'migrations' && args[2] === 'list') {
        result.stdout = 'Migrations to be applied:\n0002_security_hardening.sql';
      }
      return result;
    },
  }), /远端待执行迁移清单已变化.*重新运行/);
  const list = `wrangler d1 migrations list ${name} --remote`;
  assert.deepEqual(state.calls.slice(-2), [list, list]);
  assert.equal(state.pending, true);
  assert.equal(state.puts.size, 0);
});

for (const failure of ['failed SQL', 'still pending']) {
  test(`exit-zero migration with ${failure} stops before secrets and deployment`, async t => {
    const { state, io } = fixture(t);
    await assert.rejects(provision({ yes: true, deploy: true }, {
      ...io, spawn(bin, args, opts) {
        const result = io.spawn(bin, args, opts);
        if (args[1] === 'migrations' && args[2] === 'apply') {
          assert.equal(result.status, 0);
          if (failure === 'failed SQL') result.stdout = '│ 0001_init.sql │ ❌ │';
          else state.pending = true;
        }
        return result;
      },
    }), failure === 'failed SQL' ? /报告迁移失败/ : /无法确认远端迁移已全部完成/);
    assert.deepEqual(state.calls.slice(-2), [
      `wrangler d1 migrations apply ${name} --remote --force`,
      `wrangler d1 migrations list ${name} --remote`,
    ]);
    assert.equal(state.puts.size, 0);
    assert.ok(!state.calls.includes('pnpm build'));
    assert.ok(!state.calls.includes('wrangler deploy'));
  });
}

for (const change of ['add', 'edit', 'remove']) {
  test(`migration confirmation rejects a concurrent SQL file change (${change})`, async t => {
    const { state, io } = fixture(t);
    const base = new URL('../.wrangler/', import.meta.url);
    mkdirSync(base, { recursive: true });
    io.migrations = mkdtempSync(fileURLToPath(new URL('test-migrations-', base)));
    t.after(() => rmSync(io.migrations, { recursive: true, force: true }));
    const initial = join(io.migrations, '0001_init.sql');
    writeFileSync(initial, 'SELECT 1;');
    io.ask = label => {
      if (label.includes('应用以上远端迁移')) {
        if (change === 'add') writeFileSync(join(io.migrations, '0002_extra.sql'), 'SELECT 2;');
        if (change === 'edit') writeFileSync(initial, 'SELECT 2;');
        if (change === 'remove') rmSync(initial);
      }
      return 'y';
    };
    await assert.rejects(provision({ deploy: true }, io), /迁移文件清单或 SQL 内容已变化/);
    assert.equal(state.calls.at(-1), `wrangler d1 migrations list ${name} --remote`);
    assert.equal(state.pending, true);
    assert.ok(!existsSync(io.lock));
  });
}

for (const pending of [false, true]) {
  test(`deployment confirmation rejects SQL changes with ${pending ? 'just applied' : 'no pending'} migrations`, async t => {
    const { state, io } = fixture(t);
    state.pending = pending;
    const base = new URL('../.wrangler/', import.meta.url);
    mkdirSync(base, { recursive: true });
    io.migrations = mkdtempSync(fileURLToPath(new URL('test-migrations-', base)));
    t.after(() => rmSync(io.migrations, { recursive: true, force: true }));
    const sql = join(io.migrations, '0001_init.sql');
    writeFileSync(sql, 'SELECT 1;');
    io.ask = label => {
      if (label.includes('部署 Gallery')) writeFileSync(sql, 'SELECT 2;');
      return 'y';
    };
    await assert.rejects(provision({ deploy: true }, io), /迁移文件清单或 SQL 内容已变化.*未部署/);
    assert.equal(state.calls.includes(`wrangler d1 migrations apply ${name} --remote --force`), pending);
    assert.equal(state.pending, false);
    assert.equal(state.calls.at(-1), 'pnpm build');
    assert.ok(!state.calls.includes('wrangler deploy'));
  });
}

for (const change of ['add', 'edit', 'remove']) {
  test(`deployment confirmation rejects concurrent dist changes (${change})`, async t => {
    const { state, io } = fixture(t);
    io.ask = label => {
      if (label.includes('部署 Gallery')) {
        const js = join(io.dist, 'assets/index.js');
        if (change === 'add') writeFileSync(join(io.dist, 'assets/extra.js'), 'extra');
        if (change === 'edit') writeFileSync(js, 'http://localhost:5173');
        if (change === 'remove') rmSync(js);
      }
      return 'y';
    };
    await assert.rejects(provision({ deploy: true }, io), /dist.*未部署/);
    assert.equal(state.calls.at(-1), 'pnpm build');
    assert.ok(!state.calls.includes('wrangler deploy'));
    assert.ok(!existsSync(io.lock));
  });
}

test('interactive deployment preserves Wrangler DNS prompts while secret values stay on pipes', async t => {
  const { state, io } = fixture(t);
  await provision({ deploy: true }, io);
  assert.equal(state.stdio.get('wrangler deploy'), 'inherit');
  for (const key of keys) assert.equal(state.stdio.get(`wrangler secret put ${key}`), 'pipe');
});

test('deployment without a terminal stops before any command unless --yes explicitly accepts conflicts', async t => {
  const { state, io } = fixture(t);
  io.interactive = false;
  await assert.rejects(provision({ deploy: true }, io), /DNS/);
  assert.deepEqual(state.calls, []);
  await provision({ deploy: true, yes: true }, io);
  assert.equal(state.stdio.get('wrangler deploy'), 'pipe');
  assert.match(state.logs.join(' '), /自动覆盖.*DNS/);
});

test('CI with a TTY cannot silently approve DNS updates without --yes', async t => {
  const { state, io } = fixture(t);
  io.interactive = true;
  for (const marker of ['CI', 'GITHUB_ACTIONS', 'WORKERS_CI', 'BUILD_NUMBER']) {
    await assert.rejects(provision({ deploy: true }, { ...io, env: { ...io.env, [marker]: 'true' } }), /CI.*DNS/);
  }
  assert.deepEqual(state.calls, []);
  assert.deepEqual(state.prompts, []);
  assert.ok(!existsSync(state.local));
  await provision({ deploy: true, yes: true }, { ...io, env: { ...io.env, CI: 'true' } });
  assert.equal(state.stdio.get('wrangler deploy'), 'pipe');
});

test('conflicting account_id stops a multi-account run before D1 even with --yes', async t => {
  const { state, io } = fixture(t);
  state.accounts.push({ id: 'other', name: 'Other' });
  state.config = config.replace('{', '{\n  "account_id": "other",');
  io.env.CLOUDFLARE_ACCOUNT_ID = 'cf';
  await assert.rejects(provision({ deploy: true, yes: true }, io), /account_id.*CLOUDFLARE_ACCOUNT_ID/);
  assert.deepEqual(state.calls, ['wrangler whoami --json']);
  assert.ok(!existsSync(state.local));
  assert.ok(!existsSync(io.lock));

  io.env.CLOUDFLARE_ACCOUNT_ID = 'other';
  await provision({ yes: true }, io);
  assert.ok(state.config.includes('"account_id": "other"'));
  assert.ok(state.database);
});

test('changing account configuration during confirmation aborts before creating D1', async t => {
  const { state, io } = fixture(t);
  io.ask = () => {
    state.config = config.replace('{', '{\n  "account_id": "other",');
    return 'y';
  };
  await assert.rejects(provision({}, io), /wrangler.jsonc.*变化/);
  assert.deepEqual(state.calls, ['wrangler whoami --json', 'wrangler d1 list --json']);
  assert.ok(!existsSync(state.local));
});

test('another run is excluded while awaiting confirmation and cancellation releases the lock', async t => {
  const { state, io } = fixture(t);
  await assert.rejects(provision({}, {
    ...io,
    async ask() {
      assert.ok(existsSync(io.lock));
      await assert.rejects(provision({ yes: true, force: true }, io), /开通锁已存在/);
      assert.deepEqual(state.calls, ['wrangler whoami --json', 'wrangler d1 list --json']);
      assert.ok(existsSync(io.lock));
      return 'n';
    },
  }), /取消/);
  assert.ok(!existsSync(io.lock));
  await provision({ yes: true }, io);
  assert.ok(!existsSync(io.lock));
});

test('a session secret added during confirmation is preserved and every put follows a fresh list', async t => {
  const { state, io } = fixture(t);
  const external = randomUUID();
  io.ask = label => {
    if (label.includes('SESSION_SECRET')) state.puts.set('SESSION_SECRET', external);
    return 'y';
  };
  await provision({}, io);
  assert.ok(state.puts.get('SESSION_SECRET') === external);
  assert.ok(!state.calls.includes('wrangler secret put SESSION_SECRET'));
  assert.ok(state.calls.includes('wrangler secret put ADMIN_GITHUB_IDS'));
  state.calls.forEach((command, index) => {
    if (command.startsWith('wrangler secret put ')) assert.equal(state.calls[index - 1], 'wrangler secret list');
  });
});

test('failure to recheck a secret after confirmation prevents the write and deployment', async t => {
  const { state, io } = fixture(t);
  let lists = 0;
  await assert.rejects(provision({ yes: true, deploy: true }, {
    ...io,
    spawn(bin, args, opts) {
      if (args[0] === 'secret' && args[1] === 'list' && ++lists === 2) {
        return { status: 1, stderr: 'permission denied', stdout: '' };
      }
      return io.spawn(bin, args, opts);
    },
  }), /secret list 失败/);
  assert.equal(state.puts.size, 0);
  assert.ok(!state.calls.includes('wrangler deploy'));
  assert.ok(!existsSync(io.lock));
});

test('first run confirms every write, uses stdin, builds before deploying and skips existing resources on rerun', async t => {
  const { state, io } = fixture(t);
  await provision({ deploy: true }, io);
  assert.equal(state.prompts.length, 8);
  assert.equal(state.config, config);
  assert.deepEqual(state.binding, { database_id: uuid });
  assert.equal(statSync(state.local).mode & 0o777, 0o600);
  const written = statSync(state.local, { bigint: true }).ctimeNs;
  assert.deepEqual(state.calls.slice(-2), ['pnpm build', 'wrangler deploy']);
  assert.deepEqual([...state.puts.keys()], keys);
  assert.equal(Buffer.from(state.puts.get('SESSION_SECRET'), 'base64').length, 32);
  for (const [key, value] of state.puts) {
    if (key !== 'SESSION_SECRET') assert.ok(value === io.env[key]);
    assert.ok(![...state.logs, ...state.calls, ...state.prompts, state.config].join(' ').includes(value));
  }
  state.calls.length = 0;
  await provision({}, io);
  assert.equal(statSync(state.local, { bigint: true }).ctimeNs, written);
  assert.equal(state.temps.size, 2);
  assert.deepEqual(state.calls, ['wrangler whoami --json', 'wrangler d1 list --json',
    `wrangler d1 migrations list ${name} --remote`, 'wrangler secret list']);
  assert.match(state.logs.join(' '), /Time Travel/);
});

test('--yes skips confirmations, --force rotates secrets, empty admin IDs warn without erasing access', async t => {
  const { state, io } = fixture(t);
  await provision({ yes: true }, io);
  const first = state.puts.get('SESSION_SECRET');
  io.env.ADMIN_GITHUB_IDS = ' ';
  await provision({ yes: true, force: true }, io);
  assert.ok(state.puts.get('SESSION_SECRET') !== first);
  assert.equal(state.puts.size, 4);
  assert.equal(state.calls.filter(cmd => cmd.startsWith('wrangler secret put')).length, 7);
  assert.deepEqual(state.prompts, []);
  assert.match(state.logs.join(' '), /无人能审核/);
});

test('invalid admin or session input stops before rotating any live secrets', async t => {
  const { state, io } = fixture(t);
  await provision({ yes: true }, io);
  for (const key of ['ADMIN_GITHUB_IDS', 'SESSION_SECRET']) {
    state.calls.length = 0;
    const env = { ...io.env, [key]: 'invalid' };
    await assert.rejects(provision({ yes: true, force: true, deploy: true }, { ...io, env }), new RegExp(key));
    assert.ok(!state.calls.some(command => command.startsWith('wrangler secret put')));
    assert.ok(!state.calls.includes('wrangler deploy'));
  }
});

test('missing credentials prompt privately and secret put diagnostics never reach logs', async t => {
  const { state, io } = fixture(t);
  delete io.env.GITHUB_CLIENT_ID;
  const value = randomUUID();
  io.ask = (_label, hidden) => { assert.equal(hidden, true); return value; };
  state.failPut = true;
  await assert.rejects(provision({ yes: true, deploy: true }, io), /secret put GITHUB_CLIENT_ID 失败/);
  assert.ok(![...state.logs, ...state.calls].join(' ').includes(value));
  assert.ok(!state.calls.includes('wrangler deploy'));
});

test('failed login, rejected migration and secret list errors stop before subsequent writes', async t => {
  const { state, io } = fixture(t);
  const fail = () => ({ status: 1, stderr: 'permission denied', stdout: '' });
  await assert.rejects(provision({}, { ...io, spawn: fail }), /wrangler login/);
  state.database = true;
  await assert.rejects(provision({}, { ...io, ask: label => label.includes('应用') ? 'n' : 'y' }), /取消/);
  assert.equal(state.pending, true);
  await assert.rejects(provision({ yes: true }, {
    ...io, spawn: (bin, args, opts) => args[0] === 'secret' ? fail() : io.spawn(bin, args, opts),
  }), /secret list 失败/);
  assert.equal(state.puts.size, 0);
});

test('standalone deploy and migration inherit the latest template and only perform their own work', async t => {
  const { state, io } = fixture(t);
  const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(scripts['db:migrate:remote'], 'node scripts/provision.mjs migrate');
  assert.equal(scripts['db:import'], 'node scripts/provision.mjs import');
  state.database = true;
  await provision({ yes: true }, io);
  assert.ok(!state.calls.some(command => command.includes('d1 create')));
  assert.deepEqual(state.binding, { database_id: uuid });
  const next = config.replace('"vars": {', '"vars": { "UPDATED": "yes",');
  state.config = next;
  state.calls.length = 0;
  state.pending = true;
  const lookup = ['wrangler whoami --json', 'wrangler d1 list --json'];
  await provision({ action: 'deploy', yes: true }, io);
  assert.deepEqual(state.calls, [...lookup, 'pnpm build', 'wrangler deploy']);
  assert.ok(state.pending);
  state.calls.length = 0;
  await provision({ action: 'migrate' }, io);
  const list = `wrangler d1 migrations list ${name} --remote`;
  assert.deepEqual(state.calls, [...lookup, list, list, `wrangler d1 migrations apply ${name} --remote --force`, list]);
  assert.equal(state.temps.size, 3);
  assert.equal(state.config, next);
});

test('only provision may create a binding, and a legacy template requires explicit import', async t => {
  const { state, io } = fixture(t);
  for (const action of ['deploy', 'migrate', 'list', 'info', 'restore', 'rollback']) {
    await assert.rejects(provision({ action }, io), /未绑定生产 D1/);
  }
  const legacy = updateDatabaseId(config, uuid);
  state.config = legacy;
  await assert.rejects(provision({ yes: true, force: true }, io), /db:import/);
  assert.equal(state.config, legacy);
  assert.ok(!existsSync(state.local));
  assert.deepEqual(state.calls, []);
});

test('import saves only the old ID offline, preserving all other bytes including multibyte comments', async t => {
  const { state, io } = fixture(t);
  const base = config.replace('Keep local', '保留本地').replace('replaces', '替换').replaceAll('\n', '\r\n');
  const bound = updateDatabaseId(base, uuid);
  const git = (dir, cmd, ...args) => cmd === 'show' ? base : io.git(dir, cmd, ...args);
  for (let attempt = 0; attempt < 2; attempt++) {
    state.config = bound;
    await provision({ action: 'import' }, { ...io, git, spawn: assert.fail });
    assert.deepEqual(state.binding, { database_id: uuid });
    assert.equal(statSync(state.local).mode & 0o777, 0o600);
    assert.equal(state.config, base);
    assert.equal(updateDatabaseId(state.config, state.binding.database_id), bound);
  }
  assert.deepEqual(state.prompts, []);
  assert.equal(state.temps.size, 0);
});

for (const fault of ['staged', 'extra edits', 'conflicting ID', 'index race', 'edited after save', 'binding race']) {
  test(`offline import preserves original data on ${fault}`, async t => {
    const { state, io } = fixture(t);
    const original = updateDatabaseId(config, uuid) + (fault === 'extra edits' ? '\n' : '');
    state.config = original;
    const other = randomUUID();
    if (fault === 'conflicting ID') state.binding = other;
    const git = (dir, command, ...args) => {
      if (command === 'diff') {
        if (fault === 'staged' || (fault === 'index race' && existsSync(state.local))) throw new Error('staged');
        if (existsSync(state.local) && fault === 'edited after save') state.config = original + ' ';
        if (existsSync(state.local) && fault === 'binding race') state.binding = other;
      }
      return io.git(dir, command, ...args);
    };
    await assert.rejects(provision({ action: 'import' }, { ...io, git, spawn: assert.fail }),
      /staged|未暂存差异|database_id|变化/);
    assert.equal(state.config, original + (fault === 'edited after save' ? ' ' : ''));
    if (['staged', 'extra edits'].includes(fault)) assert.ok(!existsSync(state.local));
    else assert.equal(state.binding.database_id, ['conflicting ID', 'binding race'].includes(fault) ? other : uuid);
  });
}

test('invalid or linked local files and missing ignore protections fail before discovery', async t => {
  const { state, io } = fixture(t);
  for (const text of ['{}', 'bad', '{"database_id":"oops"}', JSON.stringify({ database_id: zero }),
    JSON.stringify({ database_id: uuid, vars: {} }), `{"database_id":"${uuid}","database_id":"${uuid}"}`]) {
    writeFileSync(state.local, text);
    await assert.rejects(provision({ yes: true, force: true }, io), /database_id/);
    assert.equal(readFileSync(state.local, 'utf8'), text);
  }
  rmSync(state.local);
  symlinkSync(state.template, state.local);
  await assert.rejects(provision({}, io), /链接/);
  rmSync(state.local);
  for (const fail of ['ls-files', 'check-ignore']) {
    const git = (dir, cmd, ...args) => cmd === fail ? '.d1.local.json' : io.git(dir, cmd, ...args);
    await assert.rejects(provision({}, { ...io, git }), /忽略且未跟踪/);
  }
  assert.deepEqual(state.calls, []);
  assert.equal(state.config, config);
});

for (const change of ['local', 'temp', 'template']) {
  test(`changing ${change} during standalone deploy aborts and cleans up`, async t => {
    const { state, io } = fixture(t);
    state.database = true;
    state.binding = uuid;
    io.ask = () => {
      if (change === 'local') state.binding = randomUUID();
      if (change === 'template') state.config += '\n';
      if (change === 'temp') {
        const path = readdirSync(io.cwd).find(file => file.startsWith('.wrangler-prod-'));
        writeFileSync(join(io.cwd, path), '{}');
      }
      return 'y';
    };
    await assert.rejects(provision({ action: 'deploy' }, io), /发生变化/);
    assert.equal(state.calls.at(-1), 'pnpm build');
  });
}

test('Time Travel info works during provisioning, queries and recovery never implicitly apply migrations', async t => {
  const { state, io } = fixture(t);
  state.database = true;
  io.ask = async label => {
    if (label.includes('列出远端')) {
      await provision({ action: 'info' }, io);
      return 'n';
    }
    return 'y';
  };
  await assert.rejects(provision({}, io), /已取消/);
  assert.equal(state.calls.at(-1), `wrangler d1 time-travel info ${name}`);
  io.ask = label => label.includes(' > ') ? 'example-123' : 'y';
  for (const [action, command] of [
    ['list', `wrangler d1 migrations list ${name} --remote`],
    ['rollback', 'wrangler rollback example-123'],
    ['restore', `wrangler d1 time-travel restore ${name} --bookmark example-123`],
  ]) {
    state.calls.length = 0;
    await provision({ action }, io);
    assert.deepEqual(state.calls, ['wrangler whoami --json', 'wrangler d1 list --json', command]);
  }
  assert.ok(state.pending);
});

test('standalone dry runs do not read configuration, acquire locks, spawn or prompt', async () => {
  const io = { get cwd() { assert.fail(); }, get lock() { assert.fail(); }, spawn: assert.fail, ask: assert.fail };
  for (const action of ['import', 'deploy', 'migrate', 'info', 'list', 'restore', 'rollback']) {
    await provision({ action, 'dry-run': true }, io);
  }
});
