<script setup lang="ts">
import { UiButton, UiCard } from '@bot-avatar/ui';
import { t } from '@/i18n';

const sections = [
  { title: 'privacy.s1Title', body: 'privacy.s1Body' },
  { title: 'privacy.s2Title', body: 'privacy.s2Body' },
  { title: 'privacy.s3Title', body: 'privacy.s3Body' },
  { title: 'privacy.s4Title', body: 'privacy.s4Body' },
  { title: 'privacy.s5Title', body: 'privacy.s5Body' },
] as const;
</script>

<template>
  <div class="container page">
    <UiCard tag="article" pad="lg" class="article">
      <header class="head">
        <div class="head-top">
          <h1>{{ t('privacy.title') }}</h1>
          <span class="updated">{{ t('privacy.updated') }}</span>
        </div>
        <p>{{ t('privacy.subtitle') }}</p>
      </header>

      <section v-for="sec in sections" :key="sec.title" class="section">
        <h2>{{ t(sec.title) }}</h2>
        <p>{{ t(sec.body) }}</p>
      </section>

      <footer class="foot">
        <UiButton to="/" variant="secondary">{{ t('common.backHome') }}</UiButton>
        <UiButton to="/terms" variant="secondary" icon="book">{{ t('privacy.switchTerms') }}</UiButton>
        <UiButton to="/publish" variant="primary" icon="plus">{{ t('home.publishCta') }}</UiButton>
      </footer>
    </UiCard>
  </div>
</template>

<style scoped>
.page {
  padding-top: 32px;
}

.article {
  max-width: 780px;
  margin: 0 auto;
  display: grid;
  gap: 24px;
}

.head {
  display: grid;
  gap: 8px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--border);
}

.head-top {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}

.head h1 {
  font-size: clamp(24px, 3.2vw, 32px);
  font-weight: 720;
  letter-spacing: -0.02em;
}

.updated {
  font-size: 13px;
  color: var(--text-3);
}

.head p {
  font-size: 15px;
  color: var(--text-2);
}

.section {
  display: grid;
  gap: 8px;
}

.section h2 {
  font-size: 17px;
  font-weight: 680;
}

.section p {
  font-size: 14.5px;
  line-height: 1.72;
  color: var(--text-2);
}

.foot {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
</style>
