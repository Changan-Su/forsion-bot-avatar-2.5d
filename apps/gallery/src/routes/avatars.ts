// Avatars: list/search, detail, thumbnail, pack download, publish/edit/delete, likes, tags, reports.
import { Hono, type Context } from 'hono';
import type { AppEnv, CurrentUser } from '../app';
import { playgroundOrigins } from '../env';
import { fail } from '../errors';
import { currentUser, decodeCursor, encodeCursor, intParam, readJson, requireActiveUser, requireUser } from '../http';
import { enforcePublishQuota, enforceRateLimit } from '../rate-limit';
import { parseSearch } from '../shared/search';
import type {
  AvatarDetail,
  AvatarListResponse,
  AvatarOrigin,
  AvatarStatus,
  AvatarSummary,
  LikeResponse,
  TagsResponse,
} from '../shared/types';
import {
  checkAvatarTags,
  checkDescription,
  checkName,
  checkPack,
  checkReport,
  identityTags,
  normalizeTag,
  parseImageDataUrl,
  type Checked,
} from '../shared/validate';
import { randomToken } from '../session';

export const avatars = new Hono<AppEnv>();

const PAGE_DEFAULT = 24;
const PAGE_MAX = 48;
const Q_MAX = 64;

/** Columns every list reads: metadata only, never `pack` or `thumb`. */
const SUMMARY_COLUMNS = `a.id, a.name, a.description, a.like_count, a.pack_size, a.status,
  a.is_original, a.source_tag, a.character_tag,
  a.created_at, a.updated_at, u.login AS author_login, u.avatar_url AS author_avatar,
  (SELECT json_group_array(tag) FROM (SELECT tag FROM avatar_tags t WHERE t.avatar_id = a.id ORDER BY tag)) AS tags`;

interface SummaryRow {
  id: string;
  name: string;
  description: string;
  like_count: number;
  pack_size: number;
  status: AvatarStatus;
  created_at: number;
  updated_at: number;
  author_login: string;
  author_avatar: string | null;
  is_original: 0 | 1 | null;
  source_tag: string | null;
  character_tag: string | null;
  tags: string;
}

const toOrigin = (r: SummaryRow): AvatarOrigin => ({
  isOriginal: r.is_original === null ? null : r.is_original === 1,
  sourceTag: r.source_tag,
  characterTag: r.character_tag,
});

const storedTags = (r: SummaryRow): string[] => JSON.parse(r.tags);

function toSummary(r: SummaryRow): AvatarSummary {
  const origin = toOrigin(r);
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    ...origin,
    tags: [...new Set([...identityTags(origin), ...storedTags(r)])],
    author: { login: r.author_login, avatarUrl: r.author_avatar },
    likeCount: r.like_count,
    packSize: r.pack_size,
    status: r.status,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
    thumbUrl: `/api/avatars/${r.id}/thumb?v=${r.updated_at}`,
  };
}

const unwrap = <T>(r: Checked<T>): T => (r.ok ? r.value : fail(r.code, r.message));

/** Escapes LIKE wildcards; used with `ESCAPE '\'`. */
const likePattern = (q: string, prefixOnly = false) => `${prefixOnly ? '' : '%'}${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

// ---- list ------------------------------------------------------------------------------------

interface ListOptions {
  /** Restrict to one author's avatars (any status when `includeAll`). */
  authorId?: number;
  includeAll?: boolean;
}

/**
 * Keyset pagination over indexed columns:
 * - sort=new: (created_at DESC, id DESC), served by idx_avatars_status_new / idx_avatars_author
 * - sort=popular: (like_count DESC, created_at DESC, id DESC), served by idx_avatars_status_popular
 * Exact tags can use idx_avatar_tags_tag. Substring searches may scan every candidate.
 */
async function listAvatars(c: Context<AppEnv>, opts: ListOptions = {}): Promise<AvatarListResponse> {
  const sort = c.req.query('sort') === 'popular' ? 'popular' : 'new';
  const limit = intParam(c.req.query('limit'), PAGE_DEFAULT, PAGE_MAX);
  const where: string[] = [];
  const binds: unknown[] = [];

  if (opts.authorId !== undefined) {
    where.push('a.author_id = ?');
    binds.push(opts.authorId);
  }
  if (!opts.includeAll) where.push(`a.status = 'published'`);

  const author = c.req.query('author')?.trim();
  if (author && opts.authorId === undefined) {
    where.push('a.author_id = (SELECT id FROM users WHERE login = ? COLLATE NOCASE LIMIT 1)');
    binds.push(author);
  }

  function requireTag(tag: string) {
    where.push('a.id IN (SELECT avatar_id FROM avatar_tags WHERE tag = ?)');
    binds.push(tag);
  }
  const tagRaw = c.req.query('tag');
  if (tagRaw) requireTag(normalizeTag(tagRaw));

  const q = c.req.query('q');
  if (opts.authorId !== undefined) {
    // /me/avatars keeps its original literal name filter, ignoring blank input.
    if (q?.trim()) {
      where.push(`a.name LIKE ? ESCAPE '\\'`);
      binds.push(likePattern(q.trim().slice(0, Q_MAX)));
    }
  } else if (q) {
    const terms = parseSearch(q);
    // An incomplete search such as "#" must not return the entire catalog.
    if (!terms.length) where.push('0');
    for (const { name, tag } of terms) {
      if (name === null) {
        requireTag(tag);
      } else if (tag) {
        where.push(`(a.name LIKE ? ESCAPE '\\' OR EXISTS (
          SELECT 1 FROM avatar_tags t WHERE t.avatar_id = a.id AND t.tag LIKE ? ESCAPE '\\'
        ))`);
        binds.push(likePattern(name), likePattern(tag));
      } else {
        where.push(`a.name LIKE ? ESCAPE '\\'`);
        binds.push(likePattern(name));
      }
    }
  }

  const cursor = sort === 'popular'
    ? decodeCursor(c.req.query('cursor'), ['number', 'number', 'string'])
    : decodeCursor(c.req.query('cursor'), ['number', 'string']);
  if (cursor) {
    if (sort === 'popular') {
      where.push('(a.like_count, a.created_at, a.id) < (?, ?, ?)');
    } else {
      where.push('(a.created_at, a.id) < (?, ?)');
    }
    binds.push(...cursor);
  }

  const order = sort === 'popular' ? 'a.like_count DESC, a.created_at DESC, a.id DESC' : 'a.created_at DESC, a.id DESC';
  const sql = `SELECT ${SUMMARY_COLUMNS} FROM avatars a JOIN users u ON u.id = a.author_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${order} LIMIT ?`;
  const { results } = await c.env.DB.prepare(sql).bind(...binds, limit + 1).all<SummaryRow>();

  const page = results.slice(0, limit);
  let nextCursor: string | null = null;
  if (results.length > limit) {
    const last = page[page.length - 1];
    nextCursor = sort === 'popular'
      ? encodeCursor([last.like_count, last.created_at, last.id])
      : encodeCursor([last.created_at, last.id]);
  }
  return { items: page.map(toSummary), nextCursor };
}

/** GET /api/avatars?q&tag&author&sort=new|popular&cursor&limit */
avatars.get('/avatars', async (c) => {
  return c.json(await listAvatars(c));
});

/** GET /api/me/avatars — the signed-in user's own avatars, including hidden and removed ones. */
avatars.get('/me/avatars', async (c) => {
  const user = await requireUser(c);
  c.header('cache-control', 'no-store');
  return c.json(await listAvatars(c, { authorId: user.id, includeAll: true }));
});

// ---- one avatar --------------------------------------------------------------------------------

interface DetailRow extends SummaryRow {
  author_id: number;
  content_version: number;
}

async function loadAvatar(c: Context<AppEnv>, id: string): Promise<DetailRow | null> {
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(id)) return null;
  return c.env.DB.prepare(
    `SELECT ${SUMMARY_COLUMNS}, a.author_id, a.content_version FROM avatars a JOIN users u ON u.id = a.author_id WHERE a.id = ?`,
  )
    .bind(id)
    .first<DetailRow>();
}

/** Visible to everyone when published; otherwise only to its author and admins. */
const canSee = (row: DetailRow, user: CurrentUser | null) =>
  row.status === 'published' || (user !== null && (user.isAdmin || user.id === row.author_id));

/** GET /api/avatars/:id */
avatars.get('/avatars/:id', async (c) => {
  const row = await loadAvatar(c, c.req.param('id'));
  const user = await currentUser(c);
  if (!row || !canSee(row, user)) fail('not_found', 'avatar not found');
  let likedByMe = false;
  if (user) {
    likedByMe = !!(await c.env.DB.prepare('SELECT 1 FROM likes WHERE user_id = ? AND avatar_id = ?')
      .bind(user.id, row!.id)
      .first());
  }
  const body: AvatarDetail = {
    ...toSummary(row!),
    likedByMe,
    isMine: user?.id === row!.author_id,
    packUrl: `/api/avatars/${row!.id}/pack`,
  };
  c.header('cache-control', 'no-store');
  return c.json(body);
});

/** GET /api/avatars/:id/thumb — the thumbnail as an image with short max-age + ETag validation. */
avatars.get('/avatars/:id/thumb', async (c) => {
  const id = c.req.param('id');
  const row = /^[A-Za-z0-9_-]{1,32}$/.test(id)
    ? await c.env.DB.prepare(`SELECT thumb, status, author_id, updated_at FROM avatars WHERE id = ?`)
        .bind(id)
        .first<{ thumb: string; status: AvatarStatus; author_id: number; updated_at: number }>()
    : null;
  if (!row) fail('not_found', 'avatar not found');
  const published = row!.status === 'published';
  if (!published) {
    // Hidden and removed avatars still show on their author's "my avatars" page and to admins.
    const user = await currentUser(c);
    if (!user || (!user.isAdmin && user.id !== row!.author_id)) {
      fail('not_found', 'avatar not found', { 'cache-control': 'no-store' });
    }
  }
  const etag = `"${id}-${row!.updated_at}"`;
  const headers: Record<string, string> = {
    etag,
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'",
    'cache-control': published ? 'public, max-age=300' : 'private, no-store',
  };
  if (!published) headers.vary = 'Cookie';
  if (published && c.req.header('if-none-match') === etag) return new Response(null, { status: 304, headers });
  const img = parseImageDataUrl(row!.thumb);
  if (!img) fail('internal', 'stored thumbnail is invalid');
  headers['content-type'] = img!.mime;
  const bytes = Uint8Array.from(atob(img!.base64), (ch) => ch.charCodeAt(0));
  return new Response(bytes, { headers });
});

/** CORS for the pack endpoint: only the bot-avatar playground origins, read-only. */
function packCors(c: Context<AppEnv>): Record<string, string> {
  const origin = c.req.header('origin');
  if (!origin || !playgroundOrigins(c.env).has(origin)) return { vary: 'Origin' };
  return {
    vary: 'Origin',
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, HEAD, OPTIONS',
    'access-control-max-age': '86400',
  };
}

avatars.options('/avatars/:id/pack', (c) => new Response(null, { status: 204, headers: packCors(c) }));

/** GET /api/avatars/:id/pack — the pack JSON, for preview and import into the playground. */
avatars.get('/avatars/:id/pack', async (c) => {
  const id = c.req.param('id');
  const cors = packCors(c);
  const row = /^[A-Za-z0-9_-]{1,32}$/.test(id)
    ? await c.env.DB.prepare(`SELECT pack, status, author_id, updated_at FROM avatars WHERE id = ?`)
        .bind(id)
        .first<{ pack: string; status: AvatarStatus; author_id: number; updated_at: number }>()
    : null;
  if (!row) {
    for (const [k, v] of Object.entries(cors)) c.header(k, v);
    fail('not_found', 'avatar not found');
  }
  const published = row!.status === 'published';
  if (!published) {
    // Authors and admins can still load a hidden or removed pack on this site (to review it).
    const user = await currentUser(c);
    const own = user !== null && (user.isAdmin || user.id === row!.author_id);
    if (!own || c.req.header('origin')) {
      for (const [k, v] of Object.entries(cors)) c.header(k, v);
      fail('gone', 'this avatar is no longer available', { 'cache-control': 'no-store' });
    }
  }
  const etag = `"${id}-${row!.updated_at}"`;
  const headers: Record<string, string> = {
    ...cors,
    'content-type': 'application/json; charset=utf-8',
    'x-content-type-options': 'nosniff',
    'cache-control': published ? 'public, max-age=60' : 'private, no-store',
    etag,
  };
  if (!published) headers.vary = 'Origin, Cookie';
  if (published && c.req.header('if-none-match') === etag) return new Response(null, { status: 304, headers });
  return new Response(row!.pack, { headers });
});

// ---- publish / edit / delete --------------------------------------------------------------------

function replaceTags(db: D1Database, id: string, tags: string[]): D1PreparedStatement[] {
  return [
    db.prepare('DELETE FROM avatar_tags WHERE avatar_id = ?').bind(id),
    ...tags.map((tag) => db.prepare('INSERT INTO avatar_tags (avatar_id, tag) VALUES (?, ?)').bind(id, tag)),
  ];
}

/** POST /api/avatars — require a declaration on every publication. */
avatars.post('/avatars', async (c) => {
  const user = await requireActiveUser(c);
  await enforceRateLimit(c, 'publish', `u:${user.id}`);
  await enforcePublishQuota(c, user.id);
  const body = (await readJson(c)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('bad_request', 'body must be a JSON object');
  if (body!.agreeDisclaimer !== true) fail('bad_request', 'you must agree to the disclaimer to publish');
  const name = unwrap(checkName(body!.name));
  const description = unwrap(checkDescription(body!.description));
  const pack = unwrap(checkPack(body!.pack));
  const origin = unwrap(checkAvatarTags(body!));

  const id = randomToken(8); // 11 characters, 64 bits
  const now = Date.now();
  const db = c.env.DB;
  await db.batch([
    db
      .prepare(
        `INSERT INTO avatars (id, author_id, name, description, pack, thumb, pack_size, status, like_count,
          content_version, created_at, updated_at, is_original, source_tag, character_tag)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'published', 0, 1, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id, user.id, name, description, pack.json, pack.thumb, pack.size, now, now,
        Number(origin.isOriginal), origin.sourceTag, origin.characterTag,
      ),
    ...replaceTags(db, id, origin.tags),
  ]);
  const row = await loadAvatar(c, id);
  const detail: AvatarDetail = { ...toSummary(row!), likedByMe: false, isMine: true, packUrl: `/api/avatars/${id}/pack` };
  return c.json(detail, 201);
});

/** PATCH /api/avatars/:id — author only, published avatars only. */
avatars.patch('/avatars/:id', async (c) => {
  const user = await requireActiveUser(c);
  await enforceRateLimit(c, 'edit', `u:${user.id}`);
  const row = await loadAvatar(c, c.req.param('id'));
  if (!row || !canSee(row, user)) fail('not_found', 'avatar not found');
  if (row!.author_id !== user.id) fail('forbidden', 'only the author can edit this avatar');
  if (row!.status !== 'published') {
    fail(
      'forbidden',
      row!.status === 'removed'
        ? 'this avatar was removed by a moderator'
        : 'this avatar is hidden pending moderation review and cannot be edited',
    );
  }

  const body = (await readJson(c)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('bad_request', 'body must be a JSON object');
  const sets: string[] = [];
  const binds: unknown[] = [];
  if (body!.name !== undefined) {
    sets.push('name = ?');
    binds.push(unwrap(checkName(body!.name)));
  }
  if (body!.description !== undefined) {
    sets.push('description = ?');
    binds.push(unwrap(checkDescription(body!.description)));
  }
  if (body!.pack !== undefined) {
    const pack = unwrap(checkPack(body!.pack));
    sets.push('pack = ?', 'thumb = ?', 'pack_size = ?');
    binds.push(pack.json, pack.thumb, pack.size);
  }
  let tags: string[] | undefined;
  const changesTags = ['isOriginal', 'sourceTag', 'characterTag', 'tags'].some((key) => key in body!);
  if (changesTags || row!.is_original === null) {
    const previous = toOrigin(row!);
    // Replace the previous identity, retaining only additional tags when tags was omitted.
    const oldIdentity = identityTags(previous);
    const extras = storedTags(row!).filter((tag) => !oldIdentity.includes(tag));
    const origin = unwrap(checkAvatarTags({ ...previous, tags: extras, ...body }));
    sets.push('is_original = ?', 'source_tag = ?', 'character_tag = ?');
    binds.push(Number(origin.isOriginal), origin.sourceTag, origin.characterTag);
    tags = origin.tags;
  }
  if (!sets.length) fail('bad_request', 'nothing to update');

  // updated_at always moves forward so thumbnail/pack ETags rotate; content_version increments so
  // reporters whose prior report was dismissed can report modified content again.
  const now = Math.max(Date.now(), row!.updated_at + 1);
  sets.push('updated_at = ?', 'content_version = content_version + 1');
  binds.push(now);
  const db = c.env.DB;
  await db.batch([
    db.prepare(`UPDATE avatars SET ${sets.join(', ')} WHERE id = ?`).bind(...binds, row!.id),
    ...(tags ? replaceTags(db, row!.id, tags) : []),
  ]);
  const updated = await loadAvatar(c, row!.id);
  const liked = await db.prepare('SELECT 1 FROM likes WHERE user_id = ? AND avatar_id = ?').bind(user.id, row!.id).first();
  const detail: AvatarDetail = { ...toSummary(updated!), likedByMe: !!liked, isMine: true, packUrl: `/api/avatars/${row!.id}/pack` };
  return c.json(detail);
});

/**
 * DELETE /api/avatars/:id — the author (only when published and never reported) or an admin.
 * Likes and tags are removed; moderation reports are preserved for audit trails.
 */
avatars.delete('/avatars/:id', async (c) => {
  const user = await requireActiveUser(c);
  const row = await loadAvatar(c, c.req.param('id'));
  if (!row || !canSee(row, user)) fail('not_found', 'avatar not found');
  if (row!.author_id !== user.id && !user.isAdmin) fail('forbidden', 'only the author or an admin can delete this avatar');
  const db = c.env.DB;
  if (!user.isAdmin) {
    if (row!.status !== 'published') {
      fail('forbidden', 'moderated avatars cannot be deleted by the author');
    }
    const hasReport = await db.prepare('SELECT 1 FROM reports WHERE avatar_id = ? LIMIT 1').bind(row!.id).first();
    if (hasReport) {
      fail('forbidden', 'avatars with moderation reports cannot be deleted by the author');
    }
  }
  // Never delete from `reports`: moderation audit history must survive avatar deletion.
  await db.batch([
    db.prepare('DELETE FROM likes WHERE avatar_id = ?').bind(row!.id),
    db.prepare('DELETE FROM avatar_tags WHERE avatar_id = ?').bind(row!.id),
    db.prepare('DELETE FROM avatars WHERE id = ?').bind(row!.id),
  ]);
  return c.body(null, 204);
});

// ---- likes ----------------------------------------------------------------------------------

async function setLike(c: Context<AppEnv>, liked: boolean) {
  const user = await requireActiveUser(c);
  await enforceRateLimit(c, 'like', `u:${user.id}`);
  const id = c.req.param('id') ?? '';
  const row = await loadAvatar(c, id);
  if (!row || row.status !== 'published') fail('not_found', 'avatar not found');
  const db = c.env.DB;
  // like_count is recounted from the likes table in the same transaction (an index-only count on
  // idx_likes_avatar), so repeating a like or an unlike is a no-op and the count can't drift.
  const results = await db.batch([
    liked
      ? db.prepare('INSERT OR IGNORE INTO likes (user_id, avatar_id, created_at) VALUES (?, ?, ?)').bind(user.id, id, Date.now())
      : db.prepare('DELETE FROM likes WHERE user_id = ? AND avatar_id = ?').bind(user.id, id),
    db
      .prepare('UPDATE avatars SET like_count = (SELECT COUNT(*) FROM likes WHERE avatar_id = ?1) WHERE id = ?1 RETURNING like_count')
      .bind(id),
  ]);
  const count = (results[1].results[0] as { like_count: number } | undefined)?.like_count ?? 0;
  const body: LikeResponse = { liked, likeCount: count };
  return c.json(body);
}

avatars.post('/avatars/:id/like', (c) => setLike(c, true));
avatars.delete('/avatars/:id/like', (c) => setLike(c, false));

// ---- tags -----------------------------------------------------------------------------------

/** GET /api/tags?q&limit — prefer prefix matches, then rank by popularity. */
avatars.get('/tags', async (c) => {
  const limit = intParam(c.req.query('limit'), 30, 100);
  const q = normalizeTag(c.req.query('q') ?? '').slice(0, Q_MAX);
  const { results } = await c.env.DB.prepare(
    `SELECT t.tag, COUNT(*) AS count FROM avatar_tags t JOIN avatars a ON a.id = t.avatar_id
     WHERE a.status = 'published' ${q ? `AND t.tag LIKE ? ESCAPE '\\'` : ''}
     GROUP BY t.tag ORDER BY ${q ? `(t.tag LIKE ? ESCAPE '\\') DESC,` : ''} count DESC, t.tag ASC LIMIT ?`,
  )
    .bind(...(q ? [likePattern(q), likePattern(q, true)] : []), limit)
    .all<{ tag: string; count: number }>();
  const body: TagsResponse = { tags: results };
  c.header('cache-control', 'public, max-age=60');
  return c.json(body);
});

// ---- reports -------------------------------------------------------------------------------

/**
 * POST /api/avatars/:id/report { reason, detail } — one report per user per avatar content
 * revision, and at most one open report per user per avatar at a time.
 */
avatars.post('/avatars/:id/report', async (c) => {
  const user = await requireActiveUser(c);
  await enforceRateLimit(c, 'report', `u:${user.id}`);
  const row = await loadAvatar(c, c.req.param('id'));
  if (!row || row.status !== 'published') fail('not_found', 'avatar not found');
  const { reason, detail } = unwrap(checkReport(await readJson(c, 16 * 1024)));
  const res = await c.env.DB.prepare(
    `INSERT INTO reports (
       avatar_id, avatar_revision, avatar_name, avatar_author_id,
       reporter_id, reason, detail, status, created_at
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)
     ON CONFLICT DO NOTHING
     RETURNING id`,
  )
    .bind(row!.id, row!.content_version, row!.name, row!.author_id, user.id, reason, detail, Date.now())
    .first<{ id: number }>();
  if (!res) fail('conflict', 'you have already reported this avatar version');
  return c.json({ id: res!.id }, 201);
});
