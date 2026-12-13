<script setup lang="ts">
import { t } from '@/i18n';

const sections = [
  { title: 'rules.s1Title', body: 'rules.s1Body' },
  { title: 'rules.s2Title', body: 'rules.s2Body' },
  { title: 'rules.s3Title', body: 'rules.s3Body' },
  { title: 'rules.s4Title', body: 'rules.s4Body' },
  { title: 'rules.s5Title', body: 'rules.s5Body' },
] as const;
</script>

<template>
  <div class="container page">
    <article class="article card">
      <header class="head">
        <h1>{{ t('rules.title') }}</h1>
        <p>{{ t('rules.subtitle') }}</p>
      </header>

      <section v-for="sec in sections" :key="sec.title" class="section">
        <h2>{{ t(sec.title) }}</h2>
        <p>{{ t(sec.body) }}</p>
      </section>

      <footer class="foot">
        <RouterLink to="/" class="btn">{{ t('common.backHome') }}</RouterLink>
        <RouterLink to="/publish" class="btn btn-primary">{{ t('home.publishCta') }}</RouterLink>
      </footer>
    </article>
  </div>
</template>

<style scoped>
.page {
  padding-top: 32px;
}

.article {
  max-width: 780px;
  margin: 0 auto;
  padding: 32px;
  display: grid;
  gap: 24px;
}

.head {
  display: grid;
  gap: 8px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--border);
}

.head h1 {
  font-size: clamp(24px, 3.2vw, 32px);
  font-weight: 800;
  letter-spacing: -0.02em;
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
  font-weight: 700;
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

@media (max-width: 640px) {
  .article {
    padding: 20px;
  }
}
</style>
