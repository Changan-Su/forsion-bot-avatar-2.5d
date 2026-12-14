<script setup lang="ts">
import { Icon, UiBadge, UiCard } from '@bot-avatar/ui';
import type { AvatarSummary } from '@shared/types';
import { t } from '@/i18n';
import { avatarStatusTone } from '@/lib/status';

defineProps<{
  avatar: AvatarSummary;
  showStatus?: boolean;
}>();
</script>

<template>
  <UiCard pad="none" class="avatar-card">
    <RouterLink :to="`/a/${encodeURIComponent(avatar.id)}`" class="card-link">
      <div class="thumb-wrap">
        <img
          :src="avatar.thumbUrl"
          :alt="avatar.name"
          class="thumb"
          loading="lazy"
          decoding="async"
        />
        <UiBadge
          v-if="showStatus"
          class="status-pill"
          :tone="avatarStatusTone(avatar.status)"
        >
          {{ t(`common.status.${avatar.status}`) }}
        </UiBadge>
      </div>
      <div class="meta">
        <h3 class="name" :title="avatar.name">{{ avatar.name }}</h3>
        <div class="row">
          <span class="author">
            <img
              v-if="avatar.author.avatarUrl"
              :src="avatar.author.avatarUrl"
              :alt="avatar.author.login"
              class="author-img"
              width="18"
              height="18"
              loading="lazy"
              decoding="async"
            />
            <span v-else class="author-img placeholder" aria-hidden="true">
              {{ avatar.author.login.slice(0, 1).toUpperCase() }}
            </span>
            <span class="author-login">@{{ avatar.author.login }}</span>
          </span>
          <span class="likes" :aria-label="t('home.likesLabel', { count: avatar.likeCount })">
            <Icon name="heart" :size="13" filled class="heart" />
            <span>{{ avatar.likeCount }}</span>
          </span>
        </div>
        <div v-if="avatar.tags.length" class="tags">
          <span v-for="tag in avatar.tags.slice(0, 3)" :key="tag" class="mini-tag">#{{ tag }}</span>
          <span v-if="avatar.tags.length > 3" class="mini-tag">+{{ avatar.tags.length - 3 }}</span>
        </div>
      </div>
    </RouterLink>
  </UiCard>
</template>

<style scoped>
.avatar-card {
  overflow: hidden;
  transition: transform 0.16s var(--ease), border-color 0.16s var(--ease), box-shadow 0.16s var(--ease);
}

.avatar-card:hover {
  transform: translateY(-2px);
  border-color: var(--brand-line);
  box-shadow: var(--shadow);
}

.card-link {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.thumb-wrap {
  position: relative;
  aspect-ratio: 1;
  background: radial-gradient(circle at 50% 42%, var(--brand-soft), var(--bg-soft) 72%);
  overflow: hidden;
  display: grid;
  place-items: center;
  border-bottom: 1px solid var(--border);
}

.thumb {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.24s var(--ease);
}

.avatar-card:hover .thumb {
  transform: scale(1.03);
}

.status-pill {
  position: absolute;
  top: 10px;
  right: 10px;
}

.meta {
  padding: 13px 14px 14px;
  display: grid;
  gap: 8px;
}

.name {
  font-size: 15px;
  font-weight: 650;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 13px;
  color: var(--text-2);
}

.author {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.author-img {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  object-fit: cover;
  flex: none;
}

.author-img.placeholder {
  display: grid;
  place-items: center;
  background: var(--surface-3);
  color: var(--text-2);
  font-size: 10px;
  font-weight: 700;
}

.author-login {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.likes {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  font-weight: 600;
  color: var(--text-2);
}

.heart {
  color: var(--danger);
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.mini-tag {
  overflow-wrap: anywhere;
  font-size: 11.5px;
  color: var(--text-3);
  background: var(--surface-2);
  padding: 2px 7px;
  border-radius: 999px;
}
</style>
