<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { CodePill, UiButton } from '@bot-avatar/ui';
import { demoAvatars } from '../../lib/avatars';
import { rinProps } from '../../lib/rin';
import { t } from '../../i18n';
import HeroStage from './HeroStage.vue';

const route = useRoute();
const avatar = computed(() => demoAvatars.value.find(a => a.id === route.query.avatar)?.bind ?? rinProps);
</script>

<template>
  <section class="hero">
    <div class="container grid">
      <div class="copy">
        <h1>
          {{ t('home.hero.title1') }}<br />
          <span class="grad">{{ t('home.hero.title2') }}</span>
        </h1>
        <p class="lead">{{ t('home.hero.lead') }}</p>
        <div class="ctas">
          <UiButton to="/docs/getting-started" variant="primary" size="lg" icon-right="arrow-right">{{ t('home.hero.start') }}</UiButton>
          <UiButton to="/maker" size="lg" icon="wand">{{ t('home.hero.make') }}</UiButton>
        </div>
        <CodePill
          code='<bot-avatar pack="mika.json" track="page"></bot-avatar>'
          :copy-label="t('common.copy')"
          :copied-label="t('common.copied')"
        />
      </div>

      <HeroStage :avatar="avatar" />
    </div>
  </section>
</template>

<style scoped>
.hero { padding: 72px 0 56px; position: relative; overflow: hidden; }
.hero::before {
  content: ""; position: absolute; inset: -40% -10% auto; height: 520px; z-index: -1; pointer-events: none;
  background: radial-gradient(ellipse 50% 60% at 70% 40%, var(--brand-soft), transparent 70%);
}
.grid { display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr); gap: 56px; align-items: center; }
.copy { display: grid; grid-template-columns: minmax(0, 1fr); gap: 22px; justify-items: start; min-width: 0; }
h1 { font-size: clamp(38px, 5.6vw, 64px); font-weight: 780; letter-spacing: -0.035em; line-height: 1.06; }
:lang(zh-CN) h1 { letter-spacing: -0.01em; line-height: 1.14; }
.grad {
  background: linear-gradient(100deg, var(--brand) 10%, #c46ae0 55%, #f19a5a 95%);
  -webkit-background-clip: text; background-clip: text; color: transparent;
}
.lead { font-size: 17.5px; line-height: 1.7; color: var(--text-2); max-width: 34em; }
.ctas { display: flex; flex-wrap: wrap; gap: 10px; }
.copy :deep(.pill) { width: max-content; max-width: 100%; }

@media (max-width: 860px) {
  .hero { padding: 40px 0 32px; }
  .grid { grid-template-columns: minmax(0, 1fr); gap: 36px; }
}
</style>
