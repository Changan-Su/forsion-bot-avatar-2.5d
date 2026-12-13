<script setup lang="ts">
import { t } from '@/i18n';

export interface LegalSection {
  readonly title: string;
  readonly body: string;
}

defineProps<{
  titleKey: string;
  updatedKey: string;
  sections: readonly LegalSection[];
}>();
</script>

<template>
  <div class="container page">
    <article class="article">
      <header class="head">
        <h1>{{ t(titleKey) }}</h1>
        <p class="updated">{{ t(updatedKey) }}</p>
      </header>

      <div class="prose">
        <template v-for="sec in sections" :key="sec.title">
          <h2>{{ t(sec.title) }}</h2>
          <p>{{ t(sec.body) }}</p>
        </template>
      </div>
    </article>
  </div>
</template>

<style scoped>
.page {
  padding-top: 40px;
}

.article {
  max-width: 760px;
  margin: 0 auto;
}

.head {
  display: grid;
  gap: 10px;
  margin-bottom: 28px;
}

.head h1 {
  font-size: clamp(28px, 3.8vw, 36px);
  font-weight: 760;
  letter-spacing: -0.025em;
  color: var(--text);
}

.head h1:lang(zh-CN) {
  letter-spacing: -0.01em;
}

.updated {
  font-size: 14px;
  color: var(--text-3);
}

@media (max-width: 640px) {
  .page {
    padding-top: 28px;
  }

  .head {
    margin-bottom: 24px;
  }
}
</style>
