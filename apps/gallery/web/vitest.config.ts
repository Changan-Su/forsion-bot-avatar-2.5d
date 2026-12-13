import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const webDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(webDir, '..');

export default defineConfig({
  root: webDir,
  resolve: {
    alias: {
      '@': path.resolve(webDir, 'src'),
      '@shared': path.resolve(rootDir, 'src/shared'),
    },
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
