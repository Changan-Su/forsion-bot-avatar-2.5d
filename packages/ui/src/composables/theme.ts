// Light / dark theme on <html data-theme>. index.html sets it before the first paint (no flash);
// this keeps it in sync, remembers an explicit choice and follows the system otherwise.
import { ref, watch, type Ref } from 'vue';

export type Theme = 'light' | 'dark';

export const DEFAULT_THEME_STORAGE_KEY = 'bot-avatar:theme';

export interface UseThemeOptions {
  /** localStorage key used to persist explicit theme choices. Defaults to `'bot-avatar:theme'`. */
  storageKey?: string;
}

export interface ThemeController {
  theme: Ref<Theme>;
  setTheme: (v: Theme) => void;
  toggleTheme: () => void;
  storageKey: string;
}

const controllers = new Map<string, ThemeController>();

function readStored(key: string): Theme | null {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return null;
  try {
    const s = window.localStorage.getItem(key);
    return s === 'light' || s === 'dark' ? s : null;
  } catch {
    return null;
  }
}

function getDarkMediaQuery(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  try {
    return window.matchMedia('(prefers-color-scheme: dark)');
  } catch {
    return null;
  }
}

function createController(storageKey: string): ThemeController {
  const media = getDarkMediaQuery();

  const initial = (): Theme => {
    const saved = readStored(storageKey);
    if (saved) return saved;
    if (media) return media.matches ? 'dark' : 'light';
    if (typeof document !== 'undefined' && document.documentElement?.dataset?.theme === 'dark') return 'dark';
    return 'light';
  };

  const theme = ref<Theme>(initial());

  if (media && typeof media.addEventListener === 'function') {
    media.addEventListener('change', (e) => {
      if (!readStored(storageKey)) theme.value = e.matches ? 'dark' : 'light';
    });
  }

  watch(
    theme,
    (v) => {
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.dataset.theme = v;
      }
    },
    { immediate: true },
  );

  function setTheme(v: Theme) {
    theme.value = v;
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
    try {
      window.localStorage.setItem(storageKey, v);
    } catch {
      /* not remembered, fine */
    }
  }

  function toggleTheme() {
    setTheme(theme.value === 'dark' ? 'light' : 'dark');
  }

  return { theme, setTheme, toggleTheme, storageKey };
}

/**
 * Access (or initialize) the reactive theme controller for a given storage key.
 * Safe to import and call in SSR / Node / Vitest environments.
 */
export function useTheme(options?: UseThemeOptions | string): ThemeController {
  const key = (typeof options === 'string' ? options : options?.storageKey) || DEFAULT_THEME_STORAGE_KEY;
  let ctrl = controllers.get(key);
  if (!ctrl) {
    ctrl = createController(key);
    controllers.set(key, ctrl);
  }
  return ctrl;
}

export function setTheme(v: Theme, storageKey = DEFAULT_THEME_STORAGE_KEY) {
  useTheme(storageKey).setTheme(v);
}

export function toggleTheme(storageKey = DEFAULT_THEME_STORAGE_KEY) {
  useTheme(storageKey).toggleTheme();
}
