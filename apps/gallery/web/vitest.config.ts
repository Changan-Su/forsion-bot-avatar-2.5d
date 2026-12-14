import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

const webDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(webDir, '..');

export default defineConfig({
  root: webDir,
  plugins: [vue({ template: { compilerOptions: { isCustomElement: tag => tag === 'bot-avatar' } } })],
  resolve: {
    dedupe: ['vue', 'vue-router'],
    alias: {
      'vitest-environment-vue-client': path.resolve(webDir, 'test/client-environment.ts'),
      '@': path.resolve(webDir, 'src'),
      '@shared': path.resolve(rootDir, 'src/shared'),
    },
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
