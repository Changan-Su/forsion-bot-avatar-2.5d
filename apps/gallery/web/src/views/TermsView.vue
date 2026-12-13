<script setup lang="ts">
import { UiButton, UiCard } from '@bot-avatar/ui';
import { t } from '@/i18n';

const sections = [
  { title: 'terms.s1Title', body: 'terms.s1Body' },
  { title: 'terms.s2Title', body: 'terms.s2Body' },
  { title: 'terms.s3Title', body: 'terms.s3Body' },
  { title: 'terms.s4Title', body: 'terms.s4Body' },
  { title: 'terms.s5Title', body: 'terms.s5Body' },
] as const;
</script>

<template>
  <div class="container page">
    <UiCard tag="article" pad="lg" class="article">
      <header class="head">
        <div class="head-top">
          <h1>{{ t('terms.title') }}</h1>
          <span class="updated">{{ t('terms.updated') }}</span>
        </div>
        <p>{{ t('terms.subtitle') }}</p>
      </header>

      <section v-for="sec in sections" :key="sec.title" class="section">
        <h2>{{ t(sec.title) }}</h2>
        <p>{{ t(sec.body) }}</p>
      </section>

      <footer class="foot">
        <UiButton to="/" variant="secondary">{{ t('common.backHome') }}</UiButton>
        <UiButton to="/privacy" variant="secondary" icon="shield">{{ t('terms.switchPrivacy') }}</UiButton>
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
