// Bindings and settings the Worker reads. Secrets come from `wrangler secret put` (or .dev.vars
// locally); plain settings from `vars` in wrangler.jsonc.
export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  /** Random string (32+ bytes) that signs session and OAuth-state cookies. */
  SESSION_SECRET: string;
  /** Comma-separated immutable numeric GitHub user IDs with admin rights. */
  ADMIN_GITHUB_IDS?: string;
  /** Comma-separated origins allowed to fetch packs cross-origin (the bot-avatar playground). */
  PLAYGROUND_ORIGINS?: string;
  /**
   * Comma-separated extra origins whose pages may make write requests, besides the Worker's own
   * origin. Only needed when the front end is served from another origin, e.g. the Vite dev
   * server (http://localhost:5174) proxying /api to `wrangler dev`.
   */
  APP_ORIGINS?: string;
  /**
   * Local development only: "1" turns on POST /api/dev/login on loopback hosts (localhost /
   * 127.0.0.1), which signs in without GitHub. Never set it in production.
   */
  DEV_LOGIN?: string;
  /** Optional overrides for D1 fixed-window rate limits (positive integers). */
  RATE_LIMIT_PUBLISH?: string;
  RATE_LIMIT_EDIT?: string;
  RATE_LIMIT_REPORT?: string;
  RATE_LIMIT_LIKE?: string;
  RATE_LIMIT_LOGIN?: string;
  /** Optional overrides for per-user avatar publish quotas (positive integers). */
  AVATAR_DAILY_QUOTA?: string;
  AVATAR_TOTAL_QUOTA?: string;
}

export const csv = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export const adminGithubIds = (env: Env): Set<number> => {
  const ids = new Set<number>();
  for (const raw of csv(env.ADMIN_GITHUB_IDS)) {
    if (!/^\d+$/.test(raw)) continue;
    const n = Number(raw);
    if (Number.isSafeInteger(n) && n > 0) ids.add(n);
  }
  return ids;
};

export const positiveInt = (value: string | undefined, fallback: number): number => {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return fallback;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
};

export const playgroundOrigins = (env: Env): Set<string> =>
  new Set(csv(env.PLAYGROUND_ORIGINS).map((s) => s.replace(/\/+$/, '')));
