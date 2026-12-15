<script setup lang="ts">
import { ref, useId, watch } from 'vue';
import { useRoute } from 'vue-router';
import { Icon, UiBadge } from '@bot-avatar/ui';
import { t } from '@/i18n';
import type { AuthUser } from '@/stores/auth';

defineProps<{ user: AuthUser; signingOut: boolean }>();
const emit = defineEmits<{ navigate: []; signOut: [] }>();
const route = useRoute();
const panelId = useId();
const root = ref<HTMLElement>();
const trigger = ref<HTMLButtonElement>();
const open = ref(false);

function closeOutside(event: Event) {
  if (!root.value?.contains(event.target as Node)) open.value = false;
}

function onEscape(event: KeyboardEvent) {
  if (open.value) event.stopPropagation();
  open.value = false;
  trigger.value?.focus();
}

function navigate() {
  open.value = false;
  emit('navigate');
}

watch(() => route.fullPath, () => { open.value = false; });
watch(open, (visible, _, onCleanup) => {
  if (!visible) return;
  trigger.value?.focus();
  document.addEventListener('pointerdown', closeOutside, true);
  document.addEventListener('focusin', closeOutside, true);
  onCleanup(() => {
    document.removeEventListener('pointerdown', closeOutside, true);
    document.removeEventListener('focusin', closeOutside, true);
  });
});
</script>

<template>
  <div ref="root" class="user-menu" @keydown.esc="onEscape">
    <button
      ref="trigger"
      type="button"
      class="user-pill"
      :aria-expanded="open"
      :aria-controls="panelId"
      @click="open = !open"
    >
      <img v-if="user.avatarUrl" :src="user.avatarUrl" alt="" class="user-avatar" width="22" height="22" />
      <span v-else class="user-avatar placeholder" aria-hidden="true">
        {{ user.login.slice(0, 1).toUpperCase() }}
      </span>
      <span class="user-login" :title="user.login">{{ user.login }}</span>
      <UiBadge v-if="user.banned" tone="danger">{{ t('common.banned') }}</UiBadge>
      <Icon class="chevron" name="chevron-right" :size="14" />
    </button>
    <Transition name="popover">
      <div v-show="open" :inert="!open" :id="panelId" class="user-panel">
        <RouterLink to="/me" class="item" @click="navigate">
          <Icon name="user" /> {{ t('site.navMe') }}
        </RouterLink>
        <RouterLink v-if="user.isAdmin" to="/admin" class="item" @click="navigate">
          <Icon name="shield" /> {{ t('site.navAdmin') }}
        </RouterLink>
        <div class="divider" />
        <button type="button" class="item" :disabled="signingOut" @click="emit('signOut')">
          <Icon name="log-out" /> {{ t('site.signOut') }}
        </button>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.user-menu {
  position: relative;
  min-width: 0;
}

.user-pill {
  display: flex;
  align-items: center;
  gap: 7px;
  max-width: 100%;
  height: 30px;
  padding: 0 8px 0 4px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  font: inherit;
  font-size: 13px;
  font-weight: 550;
  color: var(--text);
  cursor: pointer;
  transition: var(--control-transition);
}

.user-pill:is(:hover, :focus-visible),
.user-pill[aria-expanded='true'] {
  border-color: var(--border-strong);
  background: var(--surface-2);
}

.user-avatar {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  object-fit: cover;
  flex: none;
}

.placeholder {
  display: grid;
  place-items: center;
  background: var(--brand-soft);
  color: var(--brand-text);
  font-size: 11px;
  font-weight: 700;
}

.user-login {
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chevron {
  color: var(--text-2);
  transform: rotate(90deg);
  transition: transform var(--dur-base) var(--ease-out);
}

[aria-expanded='true'] .chevron {
  transform: rotate(-90deg);
}

.user-panel {
  transform-origin: top right;
  position: absolute;
  right: 0;
  top: calc(100% + 8px);
  width: 184px;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  box-shadow: var(--shadow);
}

.item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 7px 10px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  font: inherit;
  font-size: 14px;
  font-weight: 550;
  color: var(--text-2);
  cursor: pointer;
  transition: var(--control-transition);
}

.item:hover,
.item:focus-visible,
.item[aria-current='page'] {
  color: var(--text);
  background: var(--surface-2);
}

.item:active:not(:disabled) { transform: scale(0.98); }

.item:disabled {
  opacity: 0.6;
  cursor: wait;
}

.divider {
  height: 1px;
  margin: 5px 4px;
  background: var(--border);
}

@media (max-width: 860px) {
  .user-pill {
    width: 100%;
    height: 40px;
    padding: 0 10px;
    font-size: 14px;
  }
  .user-login {
    max-width: none;
  }
  .chevron {
    margin-left: auto;
  }
  .user-panel {
    position: static;
    transform-origin: top center;
    width: 100%;
    margin-top: 8px;
    box-shadow: none;
  }
  .item {
    min-height: 42px;
  }
}
</style>
