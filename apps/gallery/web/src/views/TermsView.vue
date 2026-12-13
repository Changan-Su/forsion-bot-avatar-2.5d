<script setup lang="ts">
import LegalArticle, { type LegalSection } from '@/components/LegalArticle.vue';

const sections: readonly LegalSection[] = [
  { title: 'terms.s1Title', body: 'terms.s1Body' },
  { title: 'terms.s2Title', body: 'terms.s2Body' },
  { title: 'terms.s3Title', body: 'terms.s3Body' },
  { title: 'terms.s4Title', body: 'terms.s4Body' },
  { title: 'terms.s5Title', body: 'terms.s5Body' },
];
</script>

<template>
  <LegalArticle title-key="terms.title" updated-key="terms.updated" :sections="sections" />
</template>
