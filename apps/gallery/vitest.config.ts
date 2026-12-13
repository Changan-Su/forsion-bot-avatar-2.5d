import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig(async () => {
  const migrations = await readD1Migrations('./migrations');
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            GITHUB_CLIENT_ID: 'test-client-id',
            GITHUB_CLIENT_SECRET: 'test-client-secret',
            SESSION_SECRET: 'test-session-secret-0123456789abcdef',
            // 9641975177 is the deterministic dev githubId for "admin-user"; 10001 is used in explicit ID tests.
            ADMIN_GITHUB_IDS: '9641975177, 10001',
            PLAYGROUND_ORIGINS: 'https://bot-avatar.com, http://localhost:5173',
            DEV_LOGIN: '1',
          },
        },
      }),
    ],
    test: {
      include: ['test/**/*.test.ts'],
      setupFiles: ['./test/apply-migrations.ts'],
    },
  };
});
