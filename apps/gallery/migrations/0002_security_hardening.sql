-- Security hardening: rate limiting, user bans, content revisions, and report audit preservation.

-- 1. User ban fields
ALTER TABLE users ADD COLUMN banned_at INTEGER;
ALTER TABLE users ADD COLUMN ban_reason TEXT;

-- 2. Avatar content revision counter (bumped on author PATCH so dismissed reports can be re-filed on new content)
ALTER TABLE avatars ADD COLUMN content_version INTEGER NOT NULL DEFAULT 1;

-- 3. Lightweight D1 fixed-window rate limit counter table
CREATE TABLE rate_limits (
  key       TEXT    PRIMARY KEY,
  count     INTEGER NOT NULL,
  reset_at  INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX idx_rate_limits_reset ON rate_limits (reset_at);

-- 4. Rebuild reports table:
--    - Remove ON DELETE CASCADE on avatar_id so deleting an avatar never wipes moderation audit history.
--    - Snapshot avatar_name and avatar_author_id so audit records remain readable even if an avatar is deleted.
--    - Track avatar_revision so a reporter can report again after the author edits content following a
--      dismissed report, while still preventing duplicate reports on the same revision and preventing
--      multiple simultaneous open reports from the same user on the same avatar.
CREATE TABLE reports_new (
  id               INTEGER PRIMARY KEY,
  avatar_id        TEXT    NOT NULL,
  avatar_revision  INTEGER NOT NULL DEFAULT 1,
  avatar_name      TEXT    NOT NULL DEFAULT '',
  avatar_author_id INTEGER,
  reporter_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  reason           TEXT    NOT NULL CHECK (reason IN ('copyright', 'inappropriate', 'other')),
  detail           TEXT    NOT NULL DEFAULT '',
  status           TEXT    NOT NULL DEFAULT 'open'
                   CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at       INTEGER NOT NULL,
  UNIQUE (avatar_id, reporter_id, avatar_revision)
);

INSERT INTO reports_new (
  id, avatar_id, avatar_revision, avatar_name, avatar_author_id,
  reporter_id, reason, detail, status, created_at
)
SELECT
  r.id,
  r.avatar_id,
  COALESCE(a.content_version, 1),
  COALESCE(a.name, ''),
  a.author_id,
  r.reporter_id,
  r.reason,
  r.detail,
  r.status,
  r.created_at
FROM reports r
LEFT JOIN avatars a ON a.id = r.avatar_id;

DROP TABLE reports;
ALTER TABLE reports_new RENAME TO reports;

CREATE INDEX idx_reports_status ON reports (status, created_at DESC, id DESC);
CREATE INDEX idx_reports_avatar ON reports (avatar_id);
CREATE UNIQUE INDEX idx_reports_open_unique ON reports (avatar_id, reporter_id) WHERE status = 'open';
