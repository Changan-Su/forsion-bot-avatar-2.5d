// postMessage handshake with the bot-avatar playground Maker, plus sessionStorage staging
// so a pack received before GitHub OAuth sign-in survives the redirect back to /publish.
import { checkPack, type CheckedPack } from '@shared/validate';
import { isAllowedPlaygroundOrigin } from '@/config';

export const MAKER_MSG_TYPE = 'bot-avatar-gallery';
export const PENDING_PACK_KEY = 'bot-avatar-gallery:pending-maker-pack';

export interface MakerBridgeResult {
  stop: () => void;
  waiting: boolean;
}

export function savePendingPack(json: string): boolean {
  try {
    sessionStorage.setItem(PENDING_PACK_KEY, json);
    return true;
  } catch {
    return false;
  }
}

export function loadPendingPack(): CheckedPack | null {
  try {
    const raw = sessionStorage.getItem(PENDING_PACK_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const checked = checkPack(parsed);
    if (!checked.ok) {
      sessionStorage.removeItem(PENDING_PACK_KEY);
      return null;
    }
    return checked.value;
  } catch {
    try {
      sessionStorage.removeItem(PENDING_PACK_KEY);
    } catch {
      // ignore
    }
    return null;
  }
}

export function clearPendingPack(): void {
  try {
    sessionStorage.removeItem(PENDING_PACK_KEY);
  } catch {
    // ignore
  }
}

export interface MakerBridgeOptions {
  fromMaker: boolean;
  onPack: (checked: CheckedPack) => void;
  onInvalidPack: (message: string) => void;
  allowedOrigin?: (origin: string) => boolean;
}

/**
 * Starts listening for `{ type: 'bot-avatar-gallery', step: 'pack', pack }` from an allowed
 * playground origin, and if `fromMaker` is true and `window.opener` exists, notifies the opener
 * with `{ type: 'bot-avatar-gallery', step: 'ready' }` using targetOrigin '*'.
 */
export function startMakerBridge(options: MakerBridgeOptions): MakerBridgeResult {
  const opener = typeof window !== 'undefined' ? window.opener : null;
  if (!options.fromMaker || !opener) {
    return { stop: () => {}, waiting: false };
  }

  const checkOrigin = options.allowedOrigin ?? isAllowedPlaygroundOrigin;
  let handled = false;

  const onMessage = (event: MessageEvent) => {
    if (handled) return;
    if (!checkOrigin(event.origin)) return;
    if (event.source && event.source !== opener) return;
    const data = event.data as { type?: unknown; step?: unknown; pack?: unknown } | null;
    if (!data || typeof data !== 'object') return;
    if (data.type !== MAKER_MSG_TYPE || data.step !== 'pack') return;

    handled = true;
    window.removeEventListener('message', onMessage);

    const checked = checkPack(data.pack);
    if (!checked.ok) {
      options.onInvalidPack(checked.message);
      return;
    }
    savePendingPack(checked.value.json);
    options.onPack(checked.value);
  };

  window.addEventListener('message', onMessage);

  try {
    opener.postMessage({ type: MAKER_MSG_TYPE, step: 'ready' }, '*');
  } catch {
    window.removeEventListener('message', onMessage);
    return { stop: () => {}, waiting: false };
  }

  return {
    waiting: true,
    stop: () => {
      window.removeEventListener('message', onMessage);
    },
  };
}
