<script setup lang="ts">
import { onMounted, watchEffect } from 'vue';
import SiteFooter from '@/components/SiteFooter.vue';
import SiteHeader from '@/components/SiteHeader.vue';
import { t } from '@/i18n';
import { refreshAuth } from '@/stores/auth';

onMounted(() => {
  void refreshAuth();
});

watchEffect(() => {
  if (typeof document !== 'undefined') {
    document.title = t('site.title');
  }
});
</script>

<template>
  <div class="app-shell">
    <SiteHeader />
    <main class="app-main">
      <RouterView />
    </main>
    <SiteFooter />
  </div>
</template>

<style scoped>
.app-shell {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
}

.app-main {
  flex: 1;
  padding-bottom: 56px;
}
</style>
