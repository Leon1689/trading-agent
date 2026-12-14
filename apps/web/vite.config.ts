import { defineConfig } from 'vite';
import type { ProxyOptions } from 'vite';
import { fileURLToPath } from 'node:url';

const developmentOrigin = 'http://127.0.0.1:5173';
const apiOrigin = process.env.TRADING_API_ORIGIN ?? 'http://127.0.0.1:3100';
const destination = new URL(apiOrigin);
if (
  destination.origin !== apiOrigin ||
  destination.protocol !== 'http:' ||
  destination.hostname !== '127.0.0.1'
) {
  throw new Error('TRADING_API_ORIGIN must be an explicit http://127.0.0.1:<port> origin.');
}
const proxy: ProxyOptions = {
  target: apiOrigin,
  changeOrigin: true,
  configure(server) {
    server.on('proxyReq', (proxyRequest, request) => {
      // Only this local development page may be translated to the API's Origin.
      // Cross-site or absent Origins are forwarded unchanged and rejected by the API.
      if (
        request.headers.origin === developmentOrigin &&
        request.headers.host === '127.0.0.1:5173'
      ) {
        proxyRequest.setHeader('origin', apiOrigin);
      }
    });
  },
};

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': proxy, '/auth': proxy },
  },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true },
});
