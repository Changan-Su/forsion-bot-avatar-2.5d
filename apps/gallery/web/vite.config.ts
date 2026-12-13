import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

const webDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(webDir, '..');

export default defineConfig(({ command }) => ({
  root: webDir,
  define: {
    __IS_DEV_SERVER__: JSON.stringify(command === 'serve'),
  },
  plugins: [
    vue({
      template: {
        compilerOptions: {
          isCustomElement: (tag) => tag === 'bot-avatar',
        },
      },
    }),
  ],
  resolve: {
    dedupe: ['vue', 'vue-router'],
    alias: {
      '@': path.resolve(webDir, 'src'),
      '@shared': path.resolve(rootDir, 'src/shared'),
      '@dev-login':
        command === 'serve'
          ? path.resolve(webDir, 'src/components/DevLoginModal.vue')
          : path.resolve(webDir, 'src/components/NoopDevLogin.ts'),
    },
  },
  server: {
    port: 5174,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: path.resolve(rootDir, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 1000,
  },
}));
