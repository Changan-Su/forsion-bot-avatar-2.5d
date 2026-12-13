import { ref } from 'vue';

export type Theme = 'light' | 'dark';
const STORAGE_KEY = 'gallery-theme';

function initialTheme(): Theme {
  if (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark') {
    return 'dark';
  }
  return 'light';
}

export const theme = ref<Theme>(initialTheme());

export function toggleTheme(): void {
  const next: Theme = theme.value === 'dark' ? 'light' : 'dark';
  theme.value = next;
  if (typeof document !== 'undefined') {
    if (next === 'dark') document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
  }
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // ignore
  }
}
