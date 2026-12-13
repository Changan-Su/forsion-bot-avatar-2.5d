<script setup lang="ts">
import { PLAYGROUND_ORIGIN } from '@/config';
import { t } from '@/i18n';
</script>

<template>
  <footer class="site-footer">
    <div class="container footer-inner">
      <div class="footer-brand">
        <strong>{{ t('site.title') }}</strong>
        <span class="footer-note">{{ t('site.footerNote') }}</span>
      </div>
      <div class="footer-links">
        <RouterLink to="/rules" class="footer-link">{{ t('site.footerRules') }}</RouterLink>
        <a :href="PLAYGROUND_ORIGIN" target="_blank" rel="noopener" class="footer-link">
          {{ t('site.footerPlayground') }} ↗
        </a>
      </div>
    </div>
  </footer>
</template>

<style scoped>
.site-footer {
  margin-top: auto;
  border-top: 1px solid var(--border);
  background: var(--bg-soft);
  padding: 26px 0;
}

.footer-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

.footer-brand {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 10px;
  font-size: 14px;
}

.footer-note {
  color: var(--text-2);
  font-size: 13.5px;
}

.footer-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 18px;
  font-size: 13.5px;
}

.footer-link {
  color: var(--text-2);
  transition: color 140ms var(--ease);
}

.footer-link:hover {
  color: var(--brand-text);
}
</style>
