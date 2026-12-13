import { ref, shallowRef } from 'vue';
import { addRecords } from './backup';
import { refreshSaved } from './saved';
import { setLang, t, type MsgKey } from '../i18n';
import { setTheme } from '@bot-avatar/ui';

// The site moved to bot-avatar.com from bot-avatar.jaciezyt.com and bot-avatar.zzzz.yt. Saved
// avatars live in IndexedDB, which belongs to one origin, so they stay on the old domains. Each old
// domain redirects everything here (adding ?moved=1) except /migrate.html (public/migrate.html;
// Cloudflare's asset server 307s it to /migrate, so the redirect rules spare both paths).
// startMove() opens that page as a popup on the first old domain, then sends the same popup on to
// the next one, and the windows hand the records over with postMessage:
//   old → hello, new → request, old → data { avatars, prefs } | fail,
//   new → done { added, skipped, more } | error
// Both windows are top-level, so each sees its own storage (a third-party iframe would get an empty,
// partitioned one). Messages are only sent to, and only accepted from, the expected origin.
export const OLD_ORIGINS: string[] = String(import.meta.env.VITE_OLD_ORIGINS || 'https://bot-avatar.jaciezyt.com,https://bot-avatar.zzzz.yt')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
export const NEW_ORIGIN: string = import.meta.env.VITE_NEW_ORIGIN || 'https://bot-avatar.com';
const hostOf = (origin: string) => new URL(origin).host;
export const OLD_HOSTS = OLD_ORIGINS.map(hostOf).join(' / ');
export const migrateUrl = (origin: string) => `${origin}/migrate.html`;
export const onNewSite = location.origin === NEW_ORIGIN;

const TYPE = 'bot-avatar:move';
const KEY = 'bot-avatar:moved'; // 'pending' (came through a redirect) | 'done' | 'dismissed'
const STEP_TIMEOUT = 20_000; // per old domain

function readState() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
export const moveState = ref<string | null>(readState());
function setState(v: string) {
  moveState.value = v;
  try {
    localStorage.setItem(KEY, v);
  } catch {
    /* not remembered, fine */
  }
}

export type MoveStatus =
  | { kind: 'idle' }
  | { kind: 'busy'; host: string }
  | { kind: 'ok'; added: number; skipped: number }
  /** `added` / `skipped`: what did get moved before or despite the failure. */
  | { kind: 'error'; key: MsgKey; msg?: string; added: number; skipped: number };
export const moveStatus = shallowRef<MoveStatus>({ kind: 'idle' });

/** Call once at start-up: remember a visitor who came through an old domain's redirect. */
export function initMove() {
  if (!onNewSite) return;
  const url = new URL(location.href);
  if (!url.searchParams.has('moved')) return;
  if (!moveState.value) setState('pending');
  url.searchParams.delete('moved');
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
}

export function dismissMove() {
  if (moveState.value === 'pending') setState('dismissed');
  moveStatus.value = { kind: 'idle' };
}

function applyPrefs(p: { theme?: unknown; lang?: unknown } | undefined) {
  const has = (k: string) => {
    try {
      return localStorage.getItem(k) !== null;
    } catch {
      return true;
    }
  };
  if ((p?.lang === 'zh' || p?.lang === 'en') && !has('bot-avatar:lang')) setLang(p.lang);
  if ((p?.theme === 'light' || p?.theme === 'dark') && !has('bot-avatar:theme')) setTheme(p.theme);
}

let stop: (() => void) | null = null;

/** Visits every old domain's /migrate.html in one popup and copies the saved avatars here. Call from a click. */
export function startMove() {
  stop?.();
  const queue = [...OLD_ORIGINS];
  let current = queue.shift()!;
  const target = (o: string) => `${migrateUrl(o)}?to=${encodeURIComponent(location.origin)}`;
  const win = window.open(target(current), 'bot-avatar-move', 'popup,width=520,height=440');
  if (!win) {
    moveStatus.value = { kind: 'error', key: 'move.blocked', added: 0, skipped: 0 };
    return;
  }
  let added = 0;
  let skipped = 0;
  let got = false;
  let ended = false;
  const failures: string[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  const visit = (origin: string) => {
    current = origin;
    got = false;
    moveStatus.value = { kind: 'busy', host: hostOf(origin) };
    clearTimeout(timer);
    timer = setTimeout(() => next(`${hostOf(origin)}: ${t('move.noAnswer')}`), STEP_TIMEOUT);
  };
  const next = (failure?: string) => {
    if (failure) failures.push(failure);
    const o = queue.shift();
    if (!o) return end();
    visit(o);
    win.location.href = target(o); // the opener may navigate its popup, even cross-origin
  };
  const end = async (closed = false) => {
    if (ended) return;
    ended = true;
    finish();
    await refreshSaved();
    if (closed) moveStatus.value = { kind: 'error', key: 'move.closed', added, skipped };
    else if (failures.length) moveStatus.value = { kind: 'error', key: 'move.failed', msg: failures.join('; '), added, skipped };
    else {
      setState('done');
      moveStatus.value = { kind: 'ok', added, skipped };
    }
  };
  const poll = setInterval(() => {
    if (win.closed) end(!!queue.length || !got);
  }, 500);
  const onMessage = async (e: MessageEvent) => {
    const d = e.data;
    if (e.origin !== current || e.source !== win || d?.type !== TYPE) return;
    const origin = current;
    if (d.step === 'hello') win.postMessage({ type: TYPE, step: 'request' }, origin);
    else if (d.step === 'fail') next(`${hostOf(origin)}: ${String(d.message || '?')}`);
    else if (d.step === 'data' && !got) {
      got = true;
      clearTimeout(timer);
      try {
        const r = await addRecords(Array.isArray(d.avatars) ? d.avatars : []);
        added += r.added;
        skipped += r.skipped;
        applyPrefs(d.prefs); // only fills in what this site has no value for, so the first one wins
        win.postMessage({ type: TYPE, step: 'done', added: r.added, skipped: r.skipped, more: queue.length > 0 }, origin);
        next();
      } catch (err) {
        const msg = (err as Error).message || String(err);
        win.postMessage({ type: TYPE, step: 'error', message: msg }, origin);
        next(`${hostOf(origin)}: ${msg}`);
      }
    }
  };
  function finish() {
    clearTimeout(timer);
    clearInterval(poll);
    removeEventListener('message', onMessage);
    stop = null;
  }
  stop = finish;
  addEventListener('message', onMessage);
  visit(current);
}
