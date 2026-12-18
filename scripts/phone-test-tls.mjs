import { createServer } from 'node:https';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { privateHop } from './phone-fixture.mjs';

// Tests only. WebKit's intercepted requests don't expose the HTTP-only cookie here.
// Exercise its real HTTPS cookie jar against a disposable loopback origin.
export async function testPhoneOrigin(t, root, port, paths, posts, unexpected) {
  const key = join(root, 'test-key.pem');
  const cert = join(root, 'test-cert.pem');
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-subj',
      '/CN=127.0.0.1',
      '-days',
      '1',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdio: 'ignore' },
  );
  let target;
  const files = [
    '/',
    '/index.html',
    '/mobile.css',
    '/mobile.js',
    '/mobile-worker.js',
    '/manifest.webmanifest',
    '/icon-192.png',
    '/icon-512.png',
    '/favicon.ico',
  ];
  const server = createServer(
    { key: readFileSync(key), cert: readFileSync(cert) },
    async (req, res) => {
      try {
        if (
          !target ||
          'https://' + req.headers.host !== target ||
          (req.method === 'GET'
            ? !files.includes(req.url)
            : req.method !== 'POST' ||
              !paths.includes(req.url) ||
              req.headers.origin !== target ||
              req.headers['x-trading-mobile'] !== '1')
        ) {
          unexpected.push('outside loopback fixture');
          res.writeHead(403);
          res.end();
          return;
        }
        if (req.method === 'POST') posts.push(req.url);
        const headers = {};
        for (const k of ['cookie', 'sec-fetch-site', 'content-type', 'x-trading-mobile'])
          if (req.headers[k]) headers[k] = req.headers[k];
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 9000) throw Error('test body too large');
          chunks.push(chunk);
        }
        const result = await privateHop(port, req.url, {
          headers,
          body: Buffer.concat(chunks),
          method: req.method,
        });
        res.writeHead(result.status, result.headers);
        res.end(result.body);
      } catch {
        unexpected.push('test proxy error');
        res.destroy();
      }
    },
  );
  await new Promise((resolve, reject) =>
    server.once('error', reject).listen(0, '127.0.0.1', resolve),
  );
  target = 'https://127.0.0.1:' + server.address().port;
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return target;
}
