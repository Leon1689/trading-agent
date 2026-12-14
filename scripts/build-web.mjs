import { build } from 'vite';
import { fileURLToPath } from 'node:url';

const webRoot = fileURLToPath(new URL('../apps/web/', import.meta.url));
await build({ configFile: fileURLToPath(new URL('../apps/web/vite.config.ts', import.meta.url)) });
// A single classic worker avoids unauthenticated module dependency requests during installation.
// Static fetches still pass through the application's existing session boundary.
await build({
  configFile: false,
  root: webRoot,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: {
      entry: fileURLToPath(new URL('../apps/web/src/pwa-worker.ts', import.meta.url)),
      name: 'TradingAgentPresentation',
      formats: ['iife'],
      fileName: () => 'service-worker.js',
    },
  },
});
