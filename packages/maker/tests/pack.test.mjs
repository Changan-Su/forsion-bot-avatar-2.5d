// Run from the repository root with node --test packages/maker/tests/pack.test.mjs
import { once } from 'node:events';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../../../tools/headless.mjs';

// Use the Playground's Vite and Vue to exercise its actual TypeScript modules and
// IndexedDB store in a throwaway browser profile. No Gallery service is needed.
test('Maker pack lighting and Playground round trips', async (t) => {
  const require = createRequire(new URL('../../../apps/playground/package.json', import.meta.url));
  const server = await require('vite').createServer({
    root: fileURLToPath(new URL('../../../', import.meta.url)),
    configFile: false,
    appType: 'custom',
    resolve: { alias: { vue: require.resolve('vue/dist/vue.esm-browser.js') } },
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  });
  t.after(() => server.close());
  server.middlewares.use('/', (_req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><body></body>');
  });
  await server.listen();
  const browser = await launchBrowser({ name: 'maker-pack' });
  t.after(browser.close);
  const ws = new WebSocket(browser.webSocketDebuggerUrl);
  t.after(() => ws.close());
  await once(ws, 'open');
  const result = await new Promise((resolve, reject) => {
    ws.addEventListener('close', () => reject(new Error('Browser disconnected')));
    ws.addEventListener('message', ({ data }) => {
      const msg = JSON.parse(data);
      if (msg.error) reject(new Error(msg.error.message));
      if (msg.id === 1) {
        ws.send(JSON.stringify({ id: 2, method: 'Page.navigate', params: { url: server.resolvedUrls.local[0] } }));
      } else if (msg.method === 'Page.loadEventFired') {
        const expression = "import('/packages/maker/tests/pack.browser.js').then(m => m.run())";
        ws.send(JSON.stringify({ id: 3, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
      } else if (msg.id === 3) resolve(msg.result);
    });
    ws.send(JSON.stringify({ id: 1, method: 'Page.enable' }));
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  t.diagnostic(result.result.value);
});
