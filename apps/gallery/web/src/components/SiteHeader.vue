<script setup lang="ts">
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import DevLoginModal from '@dev-login';
import { theme, toggleTheme } from '@/composables/theme';
import { PLAYGROUND_ORIGIN } from '@/config';
import { t, toggleLocale } from '@/i18n';
import { authLoaded, getLoginUrl, isAdmin, signOut, user } from '@/stores/auth';

const showDevAuth = Boolean(DevLoginModal) && __IS_DEV_SERVER__;

const route = useRoute();
const router = useRouter();
const menuOpen = ref(false);
const devModalOpen = ref(false);
const signingOut = ref(false);

async function handleSignOut() {
  if (signingOut.value) return;
  signingOut.value = true;
  try {
    await signOut();
    menuOpen.value = false;
    if (route.path === '/admin') {
      router.push('/');
    }
  } finally {
    signingOut.value = false;
  }
}

function closeMenu() {
  menuOpen.value = false;
}
</script>

<template>
  <header class="site-header">
    <div class="container header-inner">
      <div class="left">
        <RouterLink to="/" class="brand" @click="closeMenu">
          <span class="brand-mark" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="9.5" stroke="currentColor" stroke-width="2" />
              <circle cx="9" cy="10.5" r="1.5" fill="currentColor" />
              <circle cx="15" cy="10.5" r="1.5" fill="currentColor" />
              <path d="M8.5 15c1.1 1.2 2.2 1.7 3.5 1.7s2.4-.5 3.5-1.7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
            </svg>
          </span>
          <span class="brand-text">{{ t('site.title') }}</span>
        </RouterLink>

        <nav class="nav desktop-nav" :aria-label="t('site.title')">
          <RouterLink to="/" class="nav-link" :class="{ active: route.path === '/' }">
            {{ t('site.navExplore') }}
          </RouterLink>
          <RouterLink to="/publish" class="nav-link" :class="{ active: route.path === '/publish' }">
            {{ t('site.navPublish') }}
          </RouterLink>
          <RouterLink v-if="user" to="/me" class="nav-link" :class="{ active: route.path === '/me' }">
            {{ t('site.navMe') }}
          </RouterLink>
          <RouterLink v-if="isAdmin" to="/admin" class="nav-link" :class="{ active: route.path === '/admin' }">
            {{ t('site.navAdmin') }}
          </RouterLink>
          <a :href="PLAYGROUND_ORIGIN" target="_blank" rel="noopener" class="nav-link nav-ext">
            {{ t('site.navPlayground') }}
            <span aria-hidden="true">↗</span>
          </a>
        </nav>
      </div>

      <div class="right">
        <button
          type="button"
          class="btn btn-ghost btn-sm icon-btn"
          :title="theme === 'dark' ? t('site.themeLight') : t('site.themeDark')"
          :aria-label="theme === 'dark' ? t('site.themeLight') : t('site.themeDark')"
          @click="toggleTheme"
        >
          <span aria-hidden="true">{{ theme === 'dark' ? '☀' : '☾' }}</span>
        </button>

        <button
          type="button"
          class="btn btn-ghost btn-sm lang-btn"
          data-testid="lang-toggle"
          @click="toggleLocale"
        >
          {{ t('site.switchLang') }}
        </button>

        <div v-if="authLoaded" class="auth-area desktop-auth">
          <template v-if="user">
            <RouterLink to="/me" class="user-pill">
              <img
                v-if="user.avatarUrl"
                :src="user.avatarUrl"
                :alt="user.login"
                class="user-avatar"
                width="24"
                height="24"
              />
              <span v-else class="user-avatar placeholder" aria-hidden="true">
                {{ user.login.slice(0, 1).toUpperCase() }}
              </span>
              <span class="user-login">{{ user.login }}</span>
            </RouterLink>
            <button
              type="button"
              class="btn btn-sm"
              :disabled="signingOut"
              @click="handleSignOut"
            >
              {{ t('site.signOut') }}
            </button>
          </template>
          <template v-else>
            <button
              v-if="showDevAuth"
              type="button"
              class="btn btn-sm"
              data-testid="dev-signin-btn"
              @click="devModalOpen = true"
            >
              {{ t('site.devSignIn') }}
            </button>
            <a :href="getLoginUrl()" class="btn btn-primary btn-sm">
              {{ t('site.signIn') }}
            </a>
          </template>
        </div>

        <button
          type="button"
          class="btn btn-ghost btn-sm mobile-menu-btn"
          :aria-expanded="menuOpen"
          aria-label="Menu"
          @click="menuOpen = !menuOpen"
        >
          {{ menuOpen ? '✕' : '☰' }}
        </button>
      </div>
    </div>

    <div v-if="menuOpen" class="mobile-drawer">
      <div class="container drawer-inner">
        <RouterLink to="/" class="drawer-link" @click="closeMenu">{{ t('site.navExplore') }}</RouterLink>
        <RouterLink to="/publish" class="drawer-link" @click="closeMenu">{{ t('site.navPublish') }}</RouterLink>
        <RouterLink v-if="user" to="/me" class="drawer-link" @click="closeMenu">{{ t('site.navMe') }}</RouterLink>
        <RouterLink v-if="isAdmin" to="/admin" class="drawer-link" @click="closeMenu">{{ t('site.navAdmin') }}</RouterLink>
        <a :href="PLAYGROUND_ORIGIN" target="_blank" rel="noopener" class="drawer-link" @click="closeMenu">
          {{ t('site.navPlayground') }} ↗
        </a>
        <div class="drawer-sep" />
        <template v-if="user">
          <div class="drawer-user">
            <img v-if="user.avatarUrl" :src="user.avatarUrl" :alt="user.login" class="user-avatar" width="26" height="26" />
            <span v-else class="user-avatar placeholder">{{ user.login.slice(0, 1).toUpperCase() }}</span>
            <span>@{{ user.login }}</span>
          </div>
          <button type="button" class="btn" :disabled="signingOut" @click="handleSignOut">
            {{ t('site.signOut') }}
          </button>
        </template>
        <template v-else>
          <a :href="getLoginUrl()" class="btn btn-primary" @click="closeMenu">{{ t('site.signIn') }}</a>
          <button
            v-if="showDevAuth"
            type="button"
            class="btn"
            @click="() => { closeMenu(); devModalOpen = true; }"
          >
            {{ t('site.devSignIn') }}
          </button>
        </template>
      </div>
    </div>

    <component :is="DevLoginModal" v-if="showDevAuth && DevLoginModal && devModalOpen" @close="devModalOpen = false" />
  </header>
</template>

<style scoped>
.site-header {
  position: sticky;
  top: 0;
  z-index: 40;
  background: var(--header-bg);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--border);
}

.header-inner {
  height: var(--header-h);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.left {
  display: flex;
  align-items: center;
  gap: 24px;
  min-width: 0;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  font-weight: 700;
  font-size: 16px;
  letter-spacing: -0.015em;
  white-space: nowrap;
}

.brand-mark {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: var(--brand-soft);
  color: var(--brand-text);
  border: 1px solid var(--brand-line);
}

.nav {
  display: flex;
  align-items: center;
  gap: 4px;
}

.nav-link {
  padding: 6px 11px;
  border-radius: var(--radius-sm);
  font-size: 14px;
  font-weight: 500;
  color: var(--text-2);
  transition: background 140ms var(--ease), color 140ms var(--ease);
}

.nav-link:hover {
  background: var(--surface-2);
  color: var(--text);
}

.nav-link.active {
  background: var(--brand-soft);
  color: var(--brand-text);
}

.nav-ext {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.icon-btn {
  width: 34px;
  padding: 0;
  font-size: 15px;
}

.lang-btn {
  font-weight: 600;
  min-width: 44px;
}

.auth-area {
  display: flex;
  align-items: center;
  gap: 8px;
}

.user-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 3px 10px 3px 4px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  font-size: 13.5px;
  font-weight: 500;
}

.user-pill:hover {
  border-color: var(--border-strong);
  background: var(--surface-2);
}

.user-avatar {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  object-fit: cover;
}

.user-avatar.placeholder {
  display: grid;
  place-items: center;
  background: var(--brand-soft);
  color: var(--brand-text);
  font-size: 12px;
  font-weight: 700;
}

.user-login {
  max-width: 130px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mobile-menu-btn {
  display: none;
  width: 34px;
  padding: 0;
  font-size: 16px;
}

.mobile-drawer {
  display: none;
  border-top: 1px solid var(--border);
  background: var(--surface);
  padding: 14px 0 18px;
}

.drawer-inner {
  display: grid;
  gap: 8px;
}

.drawer-link {
  padding: 9px 10px;
  border-radius: var(--radius-sm);
  font-size: 15px;
  font-weight: 500;
  color: var(--text);
}

.drawer-link:hover {
  background: var(--surface-2);
}

.drawer-sep {
  height: 1px;
  background: var(--border);
  margin: 4px 0;
}

.drawer-user {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 4px;
  font-weight: 600;
  font-size: 14px;
}

@media (max-width: 820px) {
  .desktop-nav,
  .desktop-auth {
    display: none;
  }
  .mobile-menu-btn {
    display: inline-flex;
  }
  .mobile-drawer {
    display: block;
  }
}
</style>
