<script setup lang="ts">
import { UiButton } from '@bot-avatar/ui';
import { t } from '@/i18n';
</script>

<template>
  <div class="container page">
    <div class="empty-state">
      <h1>{{ t('notFound.title') }}</h1>
      <p>{{ t('notFound.desc') }}</p>
      <UiButton to="/" variant="primary">{{ t('common.backHome') }}</UiButton>
    </div>
  </div>
</template>

<style scoped>
.page {
  padding-top: 48px;
}
</style>
