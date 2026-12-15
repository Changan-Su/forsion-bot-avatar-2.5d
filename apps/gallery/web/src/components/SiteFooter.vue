<script setup lang="ts">
import { Icon } from '@bot-avatar/ui';
import SiteLogo from '@/components/SiteLogo.vue';
import { PLAYGROUND_ORIGIN } from '@/config';
import { t } from '@/i18n';
</script>

<template>
  <footer class="site-footer">
    <div class="container footer-inner">
      <SiteLogo />
      <div class="footer-links">
        <RouterLink to="/terms" class="footer-link">{{ t('site.footerTerms') }}</RouterLink>
        <RouterLink to="/privacy" class="footer-link">{{ t('site.footerPrivacy') }}</RouterLink>
        <a :href="PLAYGROUND_ORIGIN" target="_blank" rel="noopener noreferrer" class="footer-link ext">
          <span>{{ t('site.footerPlayground') }}</span>
          <Icon name="external-link" :size="13" />
        </a>
      </div>
    </div>
  </footer>
</template>

<style scoped>
.site-footer {
  margin-top: 40px;
  border-top: 1px solid var(--border);
  background: var(--bg-soft);
  padding: 32px 0 36px;
}

.footer-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
}

.footer-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 20px;
  font-size: 14px;
}

.footer-link {
  color: var(--text-2);
  transition: var(--control-transition);
}

.footer-link:is(:hover, :focus-visible) {
  color: var(--brand-text);
}

.ext {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
</style>
