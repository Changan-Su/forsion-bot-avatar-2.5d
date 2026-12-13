import { computed, ref } from 'vue';
import type { MeResponse } from '@shared/types';
import { api } from '@/lib/api';

export type AuthUser = NonNullable<MeResponse['user']>;

export const user = ref<AuthUser | null>(null);
export const authLoaded = ref(false);
export const authLoading = ref(false);
export const isSignedIn = computed(() => user.value !== null);
export const isAdmin = computed(() => user.value?.isAdmin === true);
export const isBanned = computed(() => user.value?.banned === true);
export const banReason = computed(() => user.value?.banReason ?? null);

let inflight: Promise<AuthUser | null> | null = null;

export async function refreshAuth(): Promise<AuthUser | null> {
  if (inflight) return inflight;
  authLoading.value = true;
  inflight = api
    .getMe()
    .then((res) => {
      user.value = res.user;
      authLoaded.value = true;
      return res.user;
    })
    .catch(() => {
      user.value = null;
      authLoaded.value = true;
      return null;
    })
    .finally(() => {
      authLoading.value = false;
      inflight = null;
    });
  return inflight;
}

export function getLoginUrl(returnTo?: string): string {
  const target =
    returnTo ??
    (typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search}`
      : '/');
  return `/api/auth/login?returnTo=${encodeURIComponent(target)}`;
}

export async function signOut(): Promise<void> {
  await api.logout();
  user.value = null;
}
