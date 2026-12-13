// Bindings and settings the Worker reads. Secrets come from `wrangler secret put` (or .dev.vars
// locally); plain settings from `vars` in wrangler.jsonc.
export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  /** Random string (32+ bytes) that signs session and OAuth-state cookies. */
  SESSION_SECRET: string;
  /** Comma-separated GitHub logins with admin rights. */
  ADMIN_LOGINS?: string;
  /** Comma-separated origins allowed to fetch packs cross-origin (the bot-avatar playground). */
  PLAYGROUND_ORIGINS?: string;
  /**
   * Comma-separated extra origins whose pages may make write requests, besides the Worker's own
   * origin. Only needed when the front end is served from another origin, e.g. the Vite dev
   * server (http://localhost:5174) proxying /api to `wrangler dev`.
   */
  APP_ORIGINS?: string;
  /**
   * Local development only: "1" turns on POST /api/dev/login, which signs in as any login
   * without GitHub. Never set it in production.
   */
  DEV_LOGIN?: string;
}

export const csv = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export const adminLogins = (env: Env): Set<string> =>
  new Set(csv(env.ADMIN_LOGINS).map((s) => s.toLowerCase()));

export const playgroundOrigins = (env: Env): Set<string> =>
  new Set(csv(env.PLAYGROUND_ORIGINS).map((s) => s.replace(/\/+$/, '')));
