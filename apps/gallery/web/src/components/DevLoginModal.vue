<script setup lang="ts">
import { UiButton } from '@bot-avatar/ui';
import { computed, ref } from 'vue';
import { locale, t } from '@/i18n';
import { devSignIn } from '@/lib/dev-auth';
import { refreshAuth } from '@/stores/auth';

const emit = defineEmits<{ close: []; signedIn: [] }>();
const login = ref('alice');
const submitting = ref(false);
const error = ref('');

const copy = computed(() =>
  locale.value === 'zh'
    ? {
        title: '本地开发登录',
        desc: '仅开发模式可用的快捷入口，调用 POST /api/dev/login。生产构建不包含此功能。',
        loginLabel: 'GitHub 用户名',
        loginPlaceholder: '例如 alice 或 admin-user',
        submit: '以此开发用户登录',
        signingIn: '登录中…',
        hint: '请确保 wrangler dev 的 .dev.vars 中设置了 DEV_LOGIN=1（仅 localhost/127.0.0.1 可用）；若需测试 /admin，请将返回的 githubId 加入 ADMIN_GITHUB_IDS。',
      }
    : {
        title: 'Local Dev Sign-In',
        desc: 'Development-only shortcut calling POST /api/dev/login. Not included in production builds.',
        loginLabel: 'GitHub login name',
        loginPlaceholder: 'e.g. alice or admin-user',
        submit: 'Sign in as dev user',
        signingIn: 'Signing in…',
        hint: 'Ensure DEV_LOGIN=1 is set in .dev.vars for wrangler dev (localhost/127.0.0.1 only). Add the returned githubId to ADMIN_GITHUB_IDS to test /admin.',
      },
);

async function submit() {
  const name = login.value.trim();
  if (!name || submitting.value) return;
  submitting.value = true;
  error.value = '';
  try {
    await devSignIn(name);
    await refreshAuth();
    emit('signedIn');
    emit('close');
  } catch (err) {
    error.value = (err as Error).message || t('common.unknownError');
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div
    class="modal-backdrop" role="dialog" aria-modal="true"
    @click.self="emit('close')"
    @keydown.esc.stop="!$event.isComposing && emit('close')"
  >
    <div class="modal-panel">
      <div class="modal-head">
        <h2>{{ copy.title }}</h2>
        <UiButton
          variant="ghost"
          size="sm"
          icon="x"
          class="close-btn"
          :aria-label="t('common.close')"
          @click="emit('close')"
        />
      </div>
      <p class="desc">{{ copy.desc }}</p>
      <form class="form" @submit.prevent="submit">
        <label class="field">
          <span>{{ copy.loginLabel }}</span>
          <input
            v-model="login"
            class="input"
            type="text"
            required
            pattern="[A-Za-z0-9\-]{1,39}"
            :placeholder="copy.loginPlaceholder"
            autofocus
          />
        </label>
        <p class="hint">{{ copy.hint }}</p>
        <Transition name="notice">
          <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>
        </Transition>
        <div class="actions">
          <UiButton variant="secondary" @click="emit('close')">{{ t('common.cancel') }}</UiButton>
          <UiButton type="submit" variant="primary" :disabled="submitting">
            {{ submitting ? copy.signingIn : copy.submit }}
          </UiButton>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
.modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.modal-head h2 {
  font-size: 18px;
  font-weight: 680;
}

.close-btn {
  width: 30px;
  padding: 0;
}

.desc,
.hint {
  font-size: 13.5px;
  color: var(--text-2);
}

.form {
  display: grid;
  gap: 14px;
}

.field {
  display: grid;
  gap: 6px;
  font-size: 13.5px;
  font-weight: 550;
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
</style>
