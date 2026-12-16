import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  closeSync, constants, fstatSync, fsyncSync, lstatSync, openSync, readFileSync, unlinkSync, writeFileSync, writeSync,
} from 'node:fs';
import { basename, join } from 'node:path';

export const gallery = 'bot-avatar-gallery';
const placeholder = '00000000-0000-0000-0000-000000000000';
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export function checkId(id) {
  if (typeof id !== 'string' || !uuid.test(id) || id === placeholder) throw new Error('D1 database_id 无效。');
  return id;
}

function parseGalleryConfig(source) {
  // Mask comments, keeping string literals (including URLs) and offsets intact.
  const masked = source.replace(/"(?:\\.|[^"\\])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,
    token => token.startsWith('/') ? ' '.repeat(token.length) : token);
  const json = masked.replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g,
    token => token === ',' ? ' ' : token);
  const config = JSON.parse(json);
  const targets = [gallery, 'DB'];
  const databases = config.d1_databases?.filter(db => targets.includes(db.binding) || targets.includes(db.database_name));
  const database = databases?.[0];
  if (config.name !== gallery || databases?.length !== 1 || database.binding !== 'DB' ||
      database.database_name !== gallery || typeof database.database_id !== 'string' || !uuid.test(database.database_id)) {
    throw new Error('请核对 wrangler.jsonc 的 Worker 名称和 DB 绑定，确保数据库名称与绑定唯一。');
  }
  // Locate the literal by its path, even if another database uses the same placeholder.
  // Parsing offsets separately keeps the original JSONC (including comments) intact.
  let fields = 0;
  const offsets = json.replace(/"database_id"\s*:\s*"([\da-fA-F-]+)"/g, (field, id, index) => {
    fields++;
    return '"database_id":' + (index + field.lastIndexOf(id));
  });
  const locations = JSON.parse(offsets, (key, value) => {
    if (key === 'database_id') fields--;
    return value;
  });
  const start = locations.d1_databases[config.d1_databases.indexOf(database)].database_id;
  if (fields !== 0 || !Number.isInteger(start) || !source.startsWith(database.database_id, start)) {
    throw new Error('无法唯一定位 database_id，已停止。');
  }
  return { start, old: database.database_id, accountId: config.account_id, database, assets: config.assets };
}

export function checkDatabaseBinding(configured, found) {
  if (configured !== placeholder && configured.toLowerCase() !== found?.toLowerCase()) {
    throw new Error('已配置的 database_id 与目标账号中的同名 D1 不匹配。请核对账号、库名和 ID，未建库或改绑。');
  }
}

export function updateDatabaseId(source, id) {
  checkId(id);
  const { start, old } = parseGalleryConfig(source);
  checkDatabaseBinding(old, id);
  if (old !== placeholder) return source;
  return source.slice(0, start) + id + source.slice(start + old.length);
}

function gitRead(cwd, ...args) {
  const result = spawnSync('git', ['--no-optional-locks', ...args], { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error('无法确认 Git 忽略规则或模板的索引状态，请检查工作树。');
  return result.stdout;
}

function identity(stat) {
  return [stat.dev, stat.ino, stat.ctimeNs, stat.mode, stat.nlink].join(':');
}

function snapshot(path, optional = false) {
  const stat = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  if (!stat && optional) return null;
  if (!stat?.isFile() || stat.nlink !== 1n) throw new Error(`${basename(path)} 必须是无链接的普通文件。`);
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const bytes = readFileSync(fd);
    const text = bytes.toString('utf8');
    if (!Buffer.from(text).equals(bytes) || identity(fstatSync(fd, { bigint: true })) !== identity(stat)) {
      throw new Error(`${basename(path)} 编码无效或读取时发生变化。`);
    }
    return { text, stamp: identity(stat), executable: Boolean(stat.mode & 0o100n) };
  } finally {
    closeSync(fd);
  }
}

function unchanged(path, expected) {
  const current = snapshot(path, true);
  if (current?.stamp !== expected?.stamp || current?.text !== expected?.text) {
    throw new Error(`${basename(path)} 在操作过程中发生变化，请核对配置后重试。`);
  }
}

function localId(file) {
  // One literal field only. Also reject duplicate keys, which JSON.parse would collapse.
  try {
    const { database_id } = JSON.parse(file.text);
    if (/^\s*\{\s*"database_id"\s*:\s*"[a-fA-F\d-]+"\s*\}\s*$/.test(file.text)) return checkId(database_id);
  } catch {
    // JSON parse errors can quote private values.
  }
  throw new Error('.d1.local.json 只能包含一个有效的非零 database_id。');
}

export function productionConfig({ cwd, git = gitRead }) {
  const templatePath = join(cwd, 'wrangler.jsonc');
  const localPath = join(cwd, '.d1.local.json');
  const tempPath = join(cwd, `.wrangler-prod-${randomUUID()}.jsonc`);
  const names = [basename(localPath), basename(tempPath)];
  function checkIgnored() {
    if (git(cwd, 'ls-files', '--', ...names) ||
        git(cwd, 'check-ignore', '--', ...names).trimEnd() !== names.join('\n')) {
      throw new Error('本地绑定和临时配置必须被 Git 忽略且未跟踪。');
    }
  }

  checkIgnored();
  const template = snapshot(templatePath);
  const parsed = parseGalleryConfig(template.text);
  let local = snapshot(localPath, true);
  let temp;
  let owner;

  function verify() {
    checkIgnored();
    unchanged(templatePath, template);
    unchanged(localPath, local);
    if (temp) unchanged(tempPath, temp);
  }

  function create(path, text) {
    const fd = openSync(path, 'wx', 0o600);
    try {
      if (path === tempPath) owner = fstatSync(fd, { bigint: true });
      writeFileSync(fd, text);
      if (path === localPath) fsyncSync(fd);
      const saved = snapshot(path);
      if (saved.text !== text || saved.stamp !== identity(fstatSync(fd, { bigint: true }))) {
        throw new Error(`${basename(path)} 回读不一致，已停止。`);
      }
      return saved;
    } finally {
      closeSync(fd);
    }
  }

  function save(id) {
    checkId(id);
    verify();
    if (local) {
      checkDatabaseBinding(localId(local), id);
      return;
    }
    const text = JSON.stringify({ database_id: id }) + '\n';
    local = create(localPath, text);
  }

  function bind(id) {
    const text = updateDatabaseId(template.text, id);
    save(id);
    verify();
    temp = create(tempPath, text);
    verify();
  }

  function cleanup() {
    if (!owner) return;
    const stat = lstatSync(tempPath, { bigint: true, throwIfNoEntry: false });
    if (stat?.dev === owner.dev && stat.ino === owner.ino) unlinkSync(tempPath);
  }

  function importLegacy() {
    const id = checkId(parsed.old);
    function baseline() {
      git(cwd, 'diff', '--cached', '--quiet', 'HEAD', '--', 'wrangler.jsonc');
      const mode = git(cwd, 'ls-files', '--stage', '--', 'wrangler.jsonc').split(' ')[0];
      if (mode !== (template.executable ? '100755' : '100644')) throw new Error('模板文件模式有变化。');
      const source = git(cwd, 'show', ':./wrangler.jsonc');
      const base = parseGalleryConfig(source);
      if (base.old !== placeholder || updateDatabaseId(source, id) !== template.text) {
        throw new Error('只允许 wrangler.jsonc 的 DB 生产 ID 存在未暂存差异。');
      }
      return { source, offset: Buffer.byteLength(source.slice(0, base.start)) };
    }

    const { source, offset } = baseline();
    save(id);
    if (updateDatabaseId(source, localId(local)) !== template.text || baseline().source !== source) {
      throw new Error('绑定与模板无法无损还原，请核对文件和索引。');
    }
    // Pin the original inode. Never truncate, replace, stage or restore the whole file.
    const fd = openSync(templatePath, constants.O_RDWR | constants.O_NOFOLLOW);
    try {
      verify();
      if (identity(fstatSync(fd, { bigint: true })) !== template.stamp ||
          writeSync(fd, placeholder, offset, 'utf8') !== placeholder.length) {
        throw new Error('模板已变化或占位写入不完整，请保留本地绑定并检查工作树。');
      }
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (snapshot(templatePath).text !== source) throw new Error('迁移后模板校验失败，请保留本地绑定并检查工作树。');
    unchanged(localPath, local);
  }

  return {
    ...parsed, verify, bind, cleanup, importLegacy,
    get path() { return temp ? tempPath : templatePath; },
    get id() { return local ? localId(local) : null; },
    requireTemplate() {
      if (parsed.old !== placeholder) throw new Error('模板包含旧生产绑定，请先运行 pnpm db:import。');
    },
  };
}
