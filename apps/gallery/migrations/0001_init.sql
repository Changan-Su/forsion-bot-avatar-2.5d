-- bot-avatar gallery, initial schema.
-- D1 bills by rows *scanned*, so every list query below has an index that serves both its filter
-- and its ORDER BY; the large `pack` and `thumb` columns are never selected by list queries.

CREATE TABLE users (
  id          INTEGER PRIMARY KEY,
  github_id   INTEGER NOT NULL UNIQUE,
  login       TEXT    NOT NULL,
  avatar_url  TEXT,
  created_at  INTEGER NOT NULL            -- unix ms
);
CREATE INDEX idx_users_login ON users (login COLLATE NOCASE);

CREATE TABLE avatars (
  id           TEXT    PRIMARY KEY,       -- random short id
  author_id    INTEGER NOT NULL REFERENCES users (id),
  name         TEXT    NOT NULL,
  description  TEXT    NOT NULL DEFAULT '',
  pack         TEXT    NOT NULL,          -- the bot-avatar-pack JSON, as uploaded
  thumb        TEXT    NOT NULL,          -- data URL taken from pack.layers.flat (or .face)
  pack_size    INTEGER NOT NULL,          -- bytes of `pack`
  status       TEXT    NOT NULL DEFAULT 'published'
               CHECK (status IN ('published', 'hidden', 'removed')),
  like_count   INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
-- Public listing, newest / most liked first (status is always filtered on).
CREATE INDEX idx_avatars_status_new     ON avatars (status, created_at DESC, id DESC);
CREATE INDEX idx_avatars_status_popular ON avatars (status, like_count DESC, created_at DESC, id DESC);
-- An author's own avatars (public profile and "my avatars").
CREATE INDEX idx_avatars_author         ON avatars (author_id, created_at DESC, id DESC);

CREATE TABLE avatar_tags (
  avatar_id  TEXT NOT NULL REFERENCES avatars (id) ON DELETE CASCADE,
  tag        TEXT NOT NULL,
  PRIMARY KEY (avatar_id, tag)
) WITHOUT ROWID;
CREATE INDEX idx_avatar_tags_tag ON avatar_tags (tag, avatar_id);

CREATE TABLE likes (
  user_id     INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  avatar_id   TEXT    NOT NULL REFERENCES avatars (id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (user_id, avatar_id)
) WITHOUT ROWID;
CREATE INDEX idx_likes_avatar ON likes (avatar_id);

CREATE TABLE reports (
  id           INTEGER PRIMARY KEY,
  avatar_id    TEXT    NOT NULL REFERENCES avatars (id) ON DELETE CASCADE,
  reporter_id  INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  reason       TEXT    NOT NULL CHECK (reason IN ('copyright', 'inappropriate', 'other')),
  detail       TEXT    NOT NULL DEFAULT '',
  status       TEXT    NOT NULL DEFAULT 'open'
               CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at   INTEGER NOT NULL,
  UNIQUE (avatar_id, reporter_id)
);
CREATE INDEX idx_reports_status ON reports (status, created_at DESC, id DESC);
