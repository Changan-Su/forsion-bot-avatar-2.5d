<script setup lang="ts">
import LegalArticle, { type LegalSection } from '@/components/LegalArticle.vue';

const sections: readonly LegalSection[] = [
  { title: 'privacy.s1Title', body: 'privacy.s1Body' },
  { title: 'privacy.s2Title', body: 'privacy.s2Body' },
  { title: 'privacy.s3Title', body: 'privacy.s3Body' },
  { title: 'privacy.s4Title', body: 'privacy.s4Body' },
  { title: 'privacy.s5Title', body: 'privacy.s5Body' },
];
</script>

<template>
  <LegalArticle title-key="privacy.title" updated-key="privacy.updated" :sections="sections" />
</template>
