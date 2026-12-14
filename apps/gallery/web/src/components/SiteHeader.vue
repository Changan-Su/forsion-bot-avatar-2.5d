<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { Icon, LangSwitch, ThemeToggle, UiButton } from '@bot-avatar/ui';
import DevLoginModal from '@dev-login';
import SiteLogo from '@/components/SiteLogo.vue';
import UserMenu from '@/components/UserMenu.vue';
import { PLAYGROUND_ORIGIN } from '@/config';
import { t, toggleLocale } from '@/i18n';
import { authLoaded, getLoginUrl, signOut, user } from '@/stores/auth';

const showDevAuth = Boolean(DevLoginModal) && __IS_DEV_SERVER__;

const route = useRoute();
const router = useRouter();
const menuOpen = ref(false);
const narrow = typeof window !== 'undefined' ? window.matchMedia('(max-width: 860px)') : null;
const mobile = ref(narrow?.matches ?? false);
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

function onBreakpointChange(event: MediaQueryListEvent) {
  mobile.value = event.matches;
  closeMenu();
}

onMounted(() => narrow?.addEventListener('change', onBreakpointChange));
onUnmounted(() => narrow?.removeEventListener('change', onBreakpointChange));
watch(() => route.fullPath, closeMenu);
</script>

<template>
  <header class="site-header">
    <div class="inner">
      <div class="left">
        <SiteLogo @click="closeMenu" />

        <nav class="nav desktop-nav" :aria-label="t('site.title')">
          <RouterLink to="/" class="nav-link" :class="{ on: route.path === '/' }">
            {{ t('site.navExplore') }}
          </RouterLink>
          <RouterLink to="/publish" class="nav-link" :class="{ on: route.path === '/publish' }">
            {{ t('site.navPublish') }}
          </RouterLink>
          <a :href="PLAYGROUND_ORIGIN" target="_blank" rel="noopener noreferrer" class="nav-link nav-ext">
            <span>{{ t('site.navPlayground') }}</span>
            <Icon name="external-link" :size="13" />
          </a>
        </nav>
      </div>

      <div class="tools">
        <LangSwitch
          :label="t('site.switchLang')"
          :title="t('site.language')"
          data-testid="lang-toggle"
          @toggle="toggleLocale"
        />
        <ThemeToggle
          :to-light-label="t('site.themeLight')"
          :to-dark-label="t('site.themeDark')"
        />

        <div v-if="authLoaded && !mobile" class="auth-area">
          <UserMenu v-if="user" :user="user" :signing-out="signingOut" @sign-out="handleSignOut" />
          <template v-else>
            <UiButton
              v-if="showDevAuth"
              size="sm"
              variant="secondary"
              data-testid="dev-signin-btn"
              @click="devModalOpen = true"
            >
              {{ t('site.devSignIn') }}
            </UiButton>
            <UiButton :href="getLoginUrl()" size="sm" variant="primary" icon="github">
              {{ t('site.signIn') }}
            </UiButton>
          </template>
        </div>

        <button
          type="button"
          class="icon-btn mobile-menu-btn"
          :aria-expanded="menuOpen"
          aria-label="Menu"
          @click="menuOpen = !menuOpen"
        >
          <Icon :name="menuOpen ? 'x' : 'menu'" :size="18" />
        </button>
      </div>
    </div>

    <div v-if="menuOpen" class="mobile-drawer">
      <div class="container drawer-inner">
        <RouterLink to="/" class="drawer-link" :class="{ on: route.path === '/' }" @click="closeMenu">
          {{ t('site.navExplore') }}
        </RouterLink>
        <RouterLink to="/publish" class="drawer-link" :class="{ on: route.path === '/publish' }" @click="closeMenu">
          {{ t('site.navPublish') }}
        </RouterLink>
        <a :href="PLAYGROUND_ORIGIN" target="_blank" rel="noopener noreferrer" class="drawer-link nav-ext" @click="closeMenu">
          <span>{{ t('site.navPlayground') }}</span>
          <Icon name="external-link" :size="14" />
        </a>
        <div class="drawer-sep" />
        <UserMenu
          v-if="user"
          :user="user"
          :signing-out="signingOut"
          @navigate="closeMenu"
          @sign-out="handleSignOut"
        />
        <template v-else>
          <UiButton :href="getLoginUrl()" variant="primary" icon="github" block @click="closeMenu">
            {{ t('site.signIn') }}
          </UiButton>
          <UiButton
            v-if="showDevAuth"
            variant="secondary"
            block
            @click="() => { closeMenu(); devModalOpen = true; }"
          >
            {{ t('site.devSignIn') }}
          </UiButton>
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
  z-index: 50;
  height: var(--header-h);
  background: var(--header-bg);
  backdrop-filter: saturate(1.6) blur(14px);
  -webkit-backdrop-filter: saturate(1.6) blur(14px);
  border-bottom: 1px solid var(--border);
}

.inner {
  height: 100%;
  max-width: var(--page-w);
  margin: 0 auto;
  padding: 0 var(--gutter);
  display: flex;
  align-items: center;
  gap: 28px;
}

.left {
  display: flex;
  align-items: center;
  gap: 28px;
  flex: none;
}

.nav {
  display: flex;
  align-items: center;
  gap: 4px;
}

.nav-link {
  white-space: nowrap;
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  font-size: 14px;
  font-weight: 550;
  color: var(--text-2);
  transition: color 0.15s, background-color 0.15s;
}

.nav-link:hover {
  color: var(--text);
  background: var(--surface-2);
}

.nav-link.on {
  color: var(--text);
}

.nav-ext {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.tools {
  min-width: 0;
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 4px;
}

.tools > button {
  flex: none;
  white-space: nowrap;
}

.auth-area {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: 6px;
}

.icon-btn {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border-radius: var(--radius-sm);
  border: 0;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  transition: background-color 0.15s, color 0.15s;
}

.icon-btn:hover {
  background: var(--surface-2);
  color: var(--text);
}

.mobile-menu-btn {
  display: none;
}

.mobile-drawer {
  display: none;
  max-height: calc(100dvh - var(--header-h));
  overflow-y: auto;
  border-top: 1px solid var(--border);
  background: var(--surface);
  padding: 14px 0 18px;
  box-shadow: var(--shadow);
}

.drawer-inner {
  display: grid;
  gap: 8px;
}

.drawer-link {
  padding: 9px 10px;
  border-radius: var(--radius-sm);
  font-size: 14.5px;
  font-weight: 550;
  color: var(--text-2);
  transition: background-color 0.15s, color 0.15s;
}

.drawer-link:hover,
.drawer-link.on {
  color: var(--text);
  background: var(--surface-2);
}

.drawer-sep {
  height: 1px;
  background: var(--border);
  margin: 4px 0;
}

@media (max-width: 960px) {
  .inner,
  .left {
    gap: 14px;
  }
}

@media (max-width: 860px) {
  .desktop-nav {
    display: none;
  }
  .mobile-menu-btn {
    display: grid;
  }
  .mobile-drawer {
    display: block;
  }
}

@media (max-width: 440px) {
  .inner {
    gap: 8px;
  }
  .tools :deep(.lang span) {
    display: none;
  }
  .tools :deep(.lang) {
    width: 36px;
    padding: 0;
    justify-content: center;
  }
}
</style>
