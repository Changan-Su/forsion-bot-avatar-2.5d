<script setup lang="ts">
import { onMounted, watchEffect } from 'vue';
import { useRoute } from 'vue-router';
import SiteFooter from '@/components/SiteFooter.vue';
import SiteHeader from '@/components/SiteHeader.vue';
import { t } from '@/i18n';
import { refreshAuth } from '@/stores/auth';

const route = useRoute();

onMounted(() => {
  void refreshAuth();
});

watchEffect(() => {
  if (typeof document !== 'undefined') {
    const siteTitle = t('site.title');
    const titleKey = typeof route.meta.titleKey === 'string' ? route.meta.titleKey : '';
    document.title = titleKey ? `${t(titleKey)} · ${siteTitle}` : siteTitle;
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
