<script setup lang="ts">
import { t } from '@/i18n';
</script>

<template>
  <div class="container page">
    <div class="empty-state">
      <h1>{{ t('notFound.title') }}</h1>
      <p>{{ t('notFound.desc') }}</p>
      <RouterLink to="/" class="btn btn-primary">{{ t('common.backHome') }}</RouterLink>
    </div>
  </div>
</template>

<style scoped>
.page {
  padding-top: 48px;
}
</style>
