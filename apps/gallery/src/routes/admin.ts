// Moderation: the report queue and hiding/removing/restoring avatars. Admins are the GitHub logins
// listed in ADMIN_LOGINS.
import { Hono } from 'hono';
import type { AppEnv } from '../app';
import { fail } from '../errors';
import { decodeCursor, encodeCursor, intParam, readJson, requireAdmin } from '../http';
import type { AvatarStatus, Report, ReportListResponse, ReportReason, ReportStatus } from '../shared/types';

export const admin = new Hono<AppEnv>();

const REPORT_STATUSES: readonly ReportStatus[] = ['open', 'resolved', 'dismissed'];

interface ReportRow {
  id: number;
  reason: ReportReason;
  detail: string;
  status: ReportStatus;
  created_at: number;
  reporter_login: string;
  reporter_avatar: string | null;
  avatar_id: string;
  avatar_name: string;
  avatar_status: AvatarStatus;
  author_login: string;
  author_avatar: string | null;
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
    `SELECT r.id, r.reason, r.detail, r.status, r.created_at,
       ru.login AS reporter_login, ru.avatar_url AS reporter_avatar,
       a.id AS avatar_id, a.name AS avatar_name, a.status AS avatar_status,
       au.login AS author_login, au.avatar_url AS author_avatar
     FROM reports r
     JOIN users ru ON ru.id = r.reporter_id
     JOIN avatars a ON a.id = r.avatar_id
     JOIN users au ON au.id = a.author_id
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
    createdAt: new Date(r.created_at).toISOString(),
    reporter: { login: r.reporter_login, avatarUrl: r.reporter_avatar },
    avatar: {
      id: r.avatar_id,
      name: r.avatar_name,
      status: r.avatar_status,
      author: { login: r.author_login, avatarUrl: r.author_avatar },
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
 * hide: taken down pending review, the author can still edit it; remove: taken down for good
 * (the author can only delete it); restore: published again.
 */
admin.post('/admin/avatars/:id/status', async (c) => {
  await requireAdmin(c);
  const body = (await readJson(c, 4096)) as { action?: unknown } | null;
  const status = typeof body?.action === 'string' ? STATUS_FOR_ACTION[body.action] : undefined;
  if (!status) fail('bad_request', 'action must be hide, remove or restore');
  const row = await c.env.DB.prepare('UPDATE avatars SET status = ? WHERE id = ? RETURNING id, status')
    .bind(status, c.req.param('id'))
    .first<{ id: string; status: AvatarStatus }>();
  if (!row) fail('not_found', 'avatar not found');
  return c.json(row);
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
