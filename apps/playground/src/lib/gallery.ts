// The community gallery (bot-avatar-gallery, a separate site): importing an avatar from it and
// handing a pack over to its publish page.
//
// Import: the gallery's detail page links to  <this site>/#/import?pack=<encoded pack URL>.
// Only pack URLs on the gallery's origin are fetched (so the page can't be used to fetch
// anything else), the pack is checked, previewed, and saved only when the user clicks.
//
// Publish: the Maker opens <gallery>/publish?from=maker in a new tab, and the two windows talk
// with postMessage:
//   gallery → { type: 'bot-avatar-gallery', step: 'ready' }
//   maker   → { type: 'bot-avatar-gallery', step: 'pack', pack }   (only to the gallery's origin)
// The pack is sent once, only to the window it opened and only after a `ready` from the gallery's
// origin. The gallery does its own checks (and login) from there.
import type { AvatarPack } from '@bot-avatar/core';
import { AvatarStore, type SavedAvatar } from '@bot-avatar/maker';

const originOf = (s: string) => new URL(s.trim()).origin;

// (import.meta.env.X written out in full: Vite only replaces those, not a copied `env` object)
/**
 * The gallery's address. Not final yet: set VITE_GALLERY_ORIGIN when building
 * (e.g. VITE_GALLERY_ORIGIN=https://gallery.example.com pnpm build).
 */
export const GALLERY_ORIGIN: string = originOf(import.meta.env.VITE_GALLERY_ORIGIN || 'https://gallery.bot-avatar.com');
/** Where a gallery runs locally (wrangler dev); accepted only by the dev server. */
const DEV_GALLERY_ORIGINS = ['http://localhost:8787', 'http://127.0.0.1:8787'];
/** Origins a pack may be imported from. */
export const GALLERY_ORIGINS: string[] = [...new Set([GALLERY_ORIGIN, ...(import.meta.env.DEV ? DEV_GALLERY_ORIGINS : [])])];
export const galleryHost = (origin = GALLERY_ORIGIN) => new URL(origin).host;

/** The same limit the gallery puts on a pack. */
export const MAX_PACK_BYTES = 1024 * 1024;
const MSG_TYPE = 'bot-avatar-gallery';
const LAYER_URL = /^data:image\/(webp|png|jpeg);base64,/;

// ---------- the record a gallery import is saved as ----------

/** Where an imported avatar came from; kept on the saved record. */
export interface GallerySource {
  origin: string;
  /** The gallery's avatar id, when the URL is the gallery's /api/avatars/:id/pack. */
  id: string | null;
  url: string;
  imported: string;
}
/** A saved avatar; imported ones carry `gallery` and have no source pictures. */
export type SavedRecord = SavedAvatar & { gallery?: GallerySource };

export const galleryOf = (r: SavedAvatar) => (r as SavedRecord).gallery ?? null;
/** The avatar's page on the gallery, if its id is known. */
export const galleryPage = (g: GallerySource) => (g.id ? `${g.origin}/a/${encodeURIComponent(g.id)}` : g.origin);
const sameSource = (a: GallerySource, b: GallerySource) => (a.id && b.id ? a.origin === b.origin && a.id === b.id : a.url === b.url);

// ---------- checking a pack URL and a pack ----------

export type UrlCheck = { ok: true; url: URL; source: Omit<GallerySource, 'imported'> } | { ok: false; reason: 'noUrl' | 'badUrl' | 'notAllowed'; origin?: string };

/** Accepts only http(s) URLs on a gallery origin, without credentials in them. */
export function checkPackUrl(raw: unknown): UrlCheck {
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, reason: 'noUrl' };
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, reason: 'badUrl' };
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return { ok: false, reason: 'badUrl' };
  if (!GALLERY_ORIGINS.includes(url.origin)) return { ok: false, reason: 'notAllowed', origin: url.origin };
  const id = /^\/api\/avatars\/([^/]+)\/pack\/?$/.exec(url.pathname)?.[1];
  return { ok: true, url, source: { origin: url.origin, id: id ? decodeURIComponent(id) : null, url: url.href } };
}

export type PackCheck = { ok: true; pack: AvatarPack } | { ok: false; reason: 'format' | 'version' | 'rig' | 'face' | 'layer'; layer?: string };

/** The pack rules the gallery uses: format, version, a rig, a face layer, and only inline images. */
export function checkPack(p: unknown): PackCheck {
  const o = p as Partial<AvatarPack> | null;
  if (!o || typeof o !== 'object' || o.format !== 'bot-avatar-pack') return { ok: false, reason: 'format' };
  if (o.version !== 1) return { ok: false, reason: 'version' };
  if (!o.rig || typeof o.rig !== 'object' || Array.isArray(o.rig)) return { ok: false, reason: 'rig' };
  if (!o.layers || typeof o.layers !== 'object' || typeof o.layers.face !== 'string') return { ok: false, reason: 'face' };
  for (const [k, v] of Object.entries(o.layers)) {
    if (v == null) continue;
    if (typeof v !== 'string' || !LAYER_URL.test(v)) return { ok: false, reason: 'layer', layer: k };
  }
  return { ok: true, pack: o as AvatarPack };
}

export type FetchResult = { ok: true; pack: AvatarPack } | { ok: false; reason: 'fetch'; msg: string } | { ok: false; reason: 'tooBig' } | (PackCheck & { ok: false });

/** Fetches a pack from an already checked URL (no cookies, no redirects) and checks it. */
export async function fetchPack(url: URL): Promise<FetchResult> {
  let text: string;
  try {
    const res = await fetch(url, { credentials: 'omit', redirect: 'error', cache: 'no-cache' });
    if (!res.ok) return { ok: false, reason: 'fetch', msg: `HTTP ${res.status}` };
    if (Number(res.headers.get('content-length')) > MAX_PACK_BYTES) return { ok: false, reason: 'tooBig' };
    const blob = await res.blob();
    if (blob.size > MAX_PACK_BYTES) return { ok: false, reason: 'tooBig' };
    text = await blob.text();
  } catch (err) {
    return { ok: false, reason: 'fetch', msg: (err as Error).message || String(err) };
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'format' };
  }
  return checkPack(data);
}

// ---------- saving an import ----------

/** A saved avatar that came from the same gallery avatar, if any. */
export async function findImported(source: Omit<GallerySource, 'imported'>): Promise<SavedRecord | null> {
  const all = (await AvatarStore.list()) as SavedRecord[];
  return all.find((r) => r.gallery && sameSource(r.gallery, { ...source, imported: '' })) ?? null;
}

/** Saves an imported pack; with `replace`, over that record (same id, so it keeps its place). */
export async function saveImported(pack: AvatarPack, name: string, source: Omit<GallerySource, 'imported'>, id: string, replace?: SavedRecord | null) {
  const rec: SavedRecord = {
    id: replace?.id ?? id,
    name,
    created: pack.created || new Date().toISOString(),
    pack: { ...pack, name },
    gallery: { ...source, imported: new Date().toISOString() },
  };
  await AvatarStore.put(rec);
  return rec;
}

// ---------- publishing ----------

/** `replaced`: another publish was started before this one finished. */
export type PublishResult = 'sent' | 'blocked' | 'timeout' | 'closed' | 'failed' | 'replaced';
const PUBLISH_TIMEOUT = 60_000;
let cancelPrevious: (() => void) | null = null;

/**
 * Opens the gallery's publish page and hands it the pack. Call from a click (popup blockers);
 * `pack` may still be being built, it's only needed once the gallery says it's ready.
 */
export function publishToGallery(pack: AvatarPack | Promise<AvatarPack>): Promise<PublishResult> {
  cancelPrevious?.();
  const win = window.open(`${GALLERY_ORIGIN}/publish?from=maker`, '_blank');
  if (!win) return Promise.resolve('blocked');
  return new Promise((resolve) => {
    let done = false;
    const finish = (r: PublishResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(poll);
      removeEventListener('message', onMessage);
      cancelPrevious = null;
      resolve(r);
    };
    const onMessage = async (e: MessageEvent) => {
      const d = e.data as { type?: unknown; step?: unknown } | null;
      if (e.origin !== GALLERY_ORIGIN || e.source !== win || d?.type !== MSG_TYPE || d.step !== 'ready') return;
      removeEventListener('message', onMessage); // one pack per click
      try {
        const p = await pack;
        if (done) return;
        win.postMessage({ type: MSG_TYPE, step: 'pack', pack: p }, GALLERY_ORIGIN);
        finish('sent');
      } catch (err) {
        console.error(err);
        finish('failed');
      }
    };
    const timer = setTimeout(() => finish('timeout'), PUBLISH_TIMEOUT);
    const poll = setInterval(() => win.closed && finish('closed'), 500);
    cancelPrevious = () => finish('replaced');
    addEventListener('message', onMessage);
  });
}
