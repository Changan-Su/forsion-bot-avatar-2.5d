// Moderation: the report queue, hiding/removing/restoring avatars, and banning users. Admins are
// the immutable GitHub numeric user IDs listed in ADMIN_GITHUB_IDS.
import { Hono } from 'hono';
import type { AppEnv } from '../app';
import { adminGithubIds } from '../env';
import { fail } from '../errors';
import { decodeCursor, encodeCursor, intParam, readJson, requireAdmin } from '../http';
import type {
  AdminUserBanResponse,
  AvatarStatus,
  Report,
  ReportListResponse,
  ReportReason,
  ReportStatus,
} from '../shared/types';
import { checkBanReason } from '../shared/validate';

export const admin = new Hono<AppEnv>();

const REPORT_STATUSES: readonly ReportStatus[] = ['open', 'resolved', 'dismissed'];

interface ReportRow {
  id: number;
  reason: ReportReason;
  detail: string;
  status: ReportStatus;
  avatar_revision: number;
  created_at: number;
  reporter_id: number;
  reporter_login: string;
  reporter_avatar: string | null;
  reporter_banned_at: number | null;
  reporter_ban_reason: string | null;
  avatar_id: string;
  avatar_name: string;
  avatar_status: AvatarStatus;
  avatar_deleted: number;
  author_id: number | null;
  author_login: string | null;
  author_avatar: string | null;
  author_banned_at: number | null;
  author_ban_reason: string | null;
}

/** GET /api/admin/reports?status=open|resolved|dismissed|all&cursor&limit — newest first. */
admin.get('/admin/reports', async (c) => {
  await requireAdmin(c);
  const status = c.req.query('status') ?? 'open';
  if (status !== 'all' && !REPORT_STATUSES.includes(status as ReportStatus)) fail('bad_request', 'invalid status');
  const limit = intParam(c.req.query('limit'), 50, 100);
  const where: string[] = [];
  const binds: unknown[] = [];
  if (status !== 'all') {
    where.push('r.status = ?');
    binds.push(status);
  }
  const cursor = decodeCursor(c.req.query('cursor'), ['number', 'number']);
  if (cursor) {
    where.push('(r.created_at, r.id) < (?, ?)');
    binds.push(...cursor);
  }
  const { results } = await c.env.DB.prepare(
    `SELECT r.id, r.reason, r.detail, r.status, r.avatar_revision, r.created_at,
       ru.id AS reporter_id, ru.login AS reporter_login, ru.avatar_url AS reporter_avatar,
       ru.banned_at AS reporter_banned_at, ru.ban_reason AS reporter_ban_reason,
       r.avatar_id, COALESCE(a.name, r.avatar_name) AS avatar_name,
       COALESCE(a.status, 'removed') AS avatar_status,
       CASE WHEN a.id IS NULL THEN 1 ELSE 0 END AS avatar_deleted,
       au.id AS author_id, au.login AS author_login, au.avatar_url AS author_avatar,
       au.banned_at AS author_banned_at, au.ban_reason AS author_ban_reason
     FROM reports r
     JOIN users ru ON ru.id = r.reporter_id
     LEFT JOIN avatars a ON a.id = r.avatar_id
     LEFT JOIN users au ON au.id = COALESCE(a.author_id, r.avatar_author_id)
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY r.created_at DESC, r.id DESC LIMIT ?`,
  )
    .bind(...binds, limit + 1)
    .all<ReportRow>();
  const page = results.slice(0, limit);
  const items: Report[] = page.map((r) => ({
    id: r.id,
    reason: r.reason,
    detail: r.detail,
    status: r.status,
    avatarRevision: r.avatar_revision,
    createdAt: new Date(r.created_at).toISOString(),
    reporter: {
      id: r.reporter_id,
      login: r.reporter_login,
      avatarUrl: r.reporter_avatar,
      banned: r.reporter_banned_at !== null,
      bannedAt: r.reporter_banned_at !== null ? new Date(r.reporter_banned_at).toISOString() : null,
      banReason: r.reporter_ban_reason,
    },
    avatar: {
      id: r.avatar_id,
      name: r.avatar_name,
      status: r.avatar_status,
      ...(r.avatar_deleted ? { deleted: true } : {}),
      author: {
        id: r.author_id ?? 0,
        login: r.author_login ?? 'unknown',
        avatarUrl: r.author_avatar,
        banned: r.author_banned_at !== null,
        bannedAt: r.author_banned_at !== null ? new Date(r.author_banned_at).toISOString() : null,
        banReason: r.author_ban_reason,
      },
    },
  }));
  const last = page[page.length - 1];
  const body: ReportListResponse = {
    items,
    nextCursor: results.length > limit ? encodeCursor([last.created_at, last.id]) : null,
  };
  c.header('cache-control', 'no-store');
  return c.json(body);
});

const STATUS_FOR_ACTION: Record<string, AvatarStatus> = { hide: 'hidden', remove: 'removed', restore: 'published' };

/**
 * POST /api/admin/avatars/:id/status { action: hide | remove | restore }
 * Updates status and advances updated_at monotonically so cached thumbnails/ETags rotate.
 */
admin.post('/admin/avatars/:id/status', async (c) => {
  await requireAdmin(c);
  const body = (await readJson(c, 4096)) as { action?: unknown } | null;
  const status = typeof body?.action === 'string' ? STATUS_FOR_ACTION[body.action] : undefined;
  if (!status) fail('bad_request', 'action must be hide, remove or restore');
  const row = await c.env.DB.prepare(
    'UPDATE avatars SET status = ?, updated_at = MAX(updated_at + 1, ?) WHERE id = ? RETURNING id, status, updated_at',
  )
    .bind(status, Date.now(), c.req.param('id'))
    .first<{ id: string; status: AvatarStatus; updated_at: number }>();
  if (!row) fail('not_found', 'avatar not found');
  return c.json({
    id: row!.id,
    status: row!.status,
    updatedAt: new Date(row!.updated_at).toISOString(),
  });
});

const REPORT_STATUS_FOR_ACTION: Record<string, ReportStatus> = { resolve: 'resolved', dismiss: 'dismissed' };

/** POST /api/admin/reports/:id { action: resolve | dismiss } */
admin.post('/admin/reports/:id', async (c) => {
  await requireAdmin(c);
  const id = Number.parseInt(c.req.param('id'), 10);
  if (!Number.isSafeInteger(id)) fail('not_found', 'report not found');
  const body = (await readJson(c, 4096)) as { action?: unknown } | null;
  const status = typeof body?.action === 'string' ? REPORT_STATUS_FOR_ACTION[body.action] : undefined;
  if (!status) fail('bad_request', 'action must be resolve or dismiss');
  const row = await c.env.DB.prepare('UPDATE reports SET status = ? WHERE id = ? RETURNING id, status')
    .bind(status, id)
    .first<{ id: number; status: ReportStatus }>();
  if (!row) fail('not_found', 'report not found');
  return c.json(row);
});

/**
 * POST /api/admin/users/:id/ban { action: 'ban' | 'unban', reason?: string, hideAvatars?: boolean }
 * Bans or unbans a user. When banning, published avatars are hidden by default (hideAvatars !== false).
 */
admin.post('/admin/users/:id/ban', async (c) => {
  const actor = await requireAdmin(c);
  const rawId = c.req.param('id');
  if (!/^\d+$/.test(rawId)) fail('not_found', 'user not found');
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0) fail('not_found', 'user not found');

  const body = (await readJson(c, 4096)) as { action?: unknown; reason?: unknown; hideAvatars?: unknown } | null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('bad_request', 'body must be a JSON object');
  const action = body!.action;
  if (action !== 'ban' && action !== 'unban') fail('bad_request', 'action must be ban or unban');
  if (body!.hideAvatars !== undefined && typeof body!.hideAvatars !== 'boolean') {
    fail('bad_request', 'hideAvatars must be a boolean');
  }
  const checkedReason = checkBanReason(body!.reason);
  const banReason = checkedReason.ok ? checkedReason.value : fail(checkedReason.code, checkedReason.message);

  const target = await c.env.DB.prepare('SELECT id, github_id, login FROM users WHERE id = ?')
    .bind(id)
    .first<{ id: number; github_id: number; login: string }>();
  if (!target) fail('not_found', 'user not found');

  if (action === 'ban') {
    if (target!.id === actor.id || adminGithubIds(c.env).has(target!.github_id)) {
      fail('bad_request', 'cannot ban an admin user');
    }
    const now = Date.now();
    const hideAvatars = body!.hideAvatars ?? true;
    const statements: D1PreparedStatement[] = [
      c.env.DB.prepare('UPDATE users SET banned_at = ?, ban_reason = ? WHERE id = ?').bind(
        now,
        banReason,
        target!.id,
      ),
    ];
    if (hideAvatars) {
      statements.push(
        c.env.DB.prepare(
          `UPDATE avatars SET status = 'hidden', updated_at = MAX(updated_at + 1, ?)
           WHERE author_id = ? AND status = 'published'`,
        ).bind(now, target!.id),
      );
    }
    const results = await c.env.DB.batch(statements);
    const hiddenAvatarsCount = hideAvatars ? (results[1]?.meta?.changes ?? 0) : 0;
    const res: AdminUserBanResponse = {
      id: target!.id,
      login: target!.login,
      banned: true,
      bannedAt: new Date(now).toISOString(),
      banReason,
      hiddenAvatarsCount,
    };
    return c.json(res);
  }

  await c.env.DB.prepare('UPDATE users SET banned_at = NULL, ban_reason = NULL WHERE id = ?').bind(target!.id).run();
  const res: AdminUserBanResponse = {
    id: target!.id,
    login: target!.login,
    banned: false,
    bannedAt: null,
    banReason: null,
    hiddenAvatarsCount: 0,
  };
  return c.json(res);
});
