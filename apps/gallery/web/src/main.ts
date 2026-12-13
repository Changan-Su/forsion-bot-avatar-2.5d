import '@bot-avatar/ui/styles/tokens.css';
import '@bot-avatar/ui/styles/base.css';
import '@bot-avatar/ui/styles/prose.css';
import './styles/base.css';
import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router';

createApp(App).use(router).mount('#app');
