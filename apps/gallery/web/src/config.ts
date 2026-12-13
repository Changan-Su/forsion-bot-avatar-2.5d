// Build-time configuration for integration with the bot-avatar playground.
const DEFAULT_PLAYGROUND_ORIGIN = 'https://bot-avatar.com';
const DEV_PLAYGROUND_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

export function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

export const PLAYGROUND_ORIGIN: string =
  normalizeOrigin(import.meta.env.VITE_PLAYGROUND_ORIGIN ?? '') ?? DEFAULT_PLAYGROUND_ORIGIN;

export function buildPlaygroundOrigins(
  primary: string,
  extraCsv: string | undefined,
  isDev: boolean,
): string[] {
  const set = new Set<string>();
  const p = normalizeOrigin(primary);
  if (p) set.add(p);
  if (extraCsv) {
    for (const part of extraCsv.split(',')) {
      const o = normalizeOrigin(part);
      if (o) set.add(o);
    }
  }
  if (isDev) {
    for (const o of DEV_PLAYGROUND_ORIGINS) set.add(o);
  }
  return [...set];
}

const isDevServer = typeof __IS_DEV_SERVER__ !== 'undefined' ? __IS_DEV_SERVER__ : Boolean(import.meta.env.DEV);

export const PLAYGROUND_ORIGINS: readonly string[] = buildPlaygroundOrigins(
  PLAYGROUND_ORIGIN,
  import.meta.env.VITE_PLAYGROUND_ORIGINS,
  isDevServer,
);

export function isAllowedPlaygroundOrigin(origin: string): boolean {
  return PLAYGROUND_ORIGINS.includes(origin);
}

/**
 * Builds the playground hash-router import URL for an avatar on this gallery.
 * Playground uses hash routing, so `/#/` is required.
 */
export function buildPlaygroundImportUrl(
  avatarId: string,
  galleryOrigin: string = window.location.origin,
  playgroundOrigin: string = PLAYGROUND_ORIGIN,
): string {
  const packUrl = new URL(`/api/avatars/${encodeURIComponent(avatarId)}/pack`, galleryOrigin).href;
  return `${playgroundOrigin}/#/import?pack=${encodeURIComponent(packUrl)}`;
}
