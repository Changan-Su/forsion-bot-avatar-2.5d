// First: drops the ?moved=1 the old domain's redirect adds, before the router is created (its
// hash history takes the current path + query as its base).
import './lib/move-init';
import { createApp } from 'vue';
import { BotAvatarPlugin } from '@bot-avatar/vue';
import App from './App.vue';
import { router } from './router';
import '@bot-avatar/ui/styles/tokens.css';
import '@bot-avatar/ui/styles/base.css';
import '@bot-avatar/ui/styles/code.css';
import '@bot-avatar/ui/styles/prose.css';

createApp(App).use(router).use(BotAvatarPlugin).mount('#app');
