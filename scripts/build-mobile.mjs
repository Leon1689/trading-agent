#!/usr/bin/env node
// Separate public companion build. There is no proxy, private bootstrap, or copy of the main dist.
import { createHash } from 'node:crypto';
import { copyFile, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { build } from 'vite';
import { receiptOrigin } from '../packages/contracts/src/receipt-box.ts';
import { messages } from '../apps/web/src/shared/messages.ts';
const root = fileURLToPath(new URL('../apps/web/', import.meta.url));
async function generate(privateSite) {
  const outDir = fileURLToPath(
    new URL(privateSite ? '../dist/private-mobile/' : '../dist/mobile/', import.meta.url),
  );
  const source = join(root, 'src/mobile');
  const files = ['index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
  const publicAssets = [...files, 'mobile.css', 'mobile.js'];
  const copies = await Promise.all(
    [
      ...(privateSite
        ? [
            'mobile/private.tsx',
            'mobile/PhoneChat.tsx',
            'shared/ToolActivity.tsx',
            'mobile/PhoneCosts.tsx',
            'features/positions/StockCostCard.tsx',
          ]
        : ['mobile/main.tsx', 'mobile/ExampleThread.tsx']),
      'mobile/shell.tsx',
      'mobile/Composer.tsx',
      'mobile/MobilePush.tsx',
      'mobile/PhoneHistory.tsx',
      'mobile/alert-history.ts',
      'shared/PairingCode.tsx',
      'shared/PhoneQr.tsx',
      'features/voice/VoiceInput.tsx',
      'features/voice/ReadAloud.tsx',
      'features/voice/error-copy.ts',
      'features/voice/dictation.ts',
    ].map((name) => readFile(join(root, 'src', name), 'utf8')),
  );
  const visible = Object.fromEntries(
    Object.entries(messages).filter(([k]) =>
      copies.some((body) => body.includes("'" + k + "'") || body.includes('"' + k + '"')),
    ),
  );
  const license = await readFile(
    new URL('../node_modules/qr/LICENSE-MIT', import.meta.url),
    'utf8',
  );
  const options = {
    configFile: false,
    envDir: false,
    root,
    publicDir: false,
    logLevel: 'warn',
    define: { 'process.env.NODE_ENV': '"production"' },
  };
  await build({
    ...options,
    plugins: [
      {
        name: 'mobile-only-translations',
        enforce: 'pre',
        load(key) {
          if (key.replaceAll('\\', '/').endsWith('/src/shared/messages.ts'))
            return 'export const messages=' + JSON.stringify(visible);
        },
      },
    ],
    build: {
      outDir,
      emptyOutDir: true,
      target: 'es2022',
      lib: {
        entry: join(source, privateSite ? 'private.tsx' : 'main.tsx'),
        name: 'TradingAgentMobile',
        formats: ['iife'],
        fileName: () => 'mobile.js',
        cssFileName: 'mobile',
      },
    },
  });
  await Promise.all(files.map((file) => copyFile(join(root, 'mobile', file), join(outDir, file))));
  if (privateSite) {
    const path = join(outDir, 'index.html');
    const html = await readFile(path, 'utf8');
    await writeFile(
      path,
      html.replace("connect-src 'none'", "connect-src 'self'").replace('手机助手', '私人工作台'),
    );
    const file = join(outDir, 'manifest.webmanifest');
    const manifest = JSON.parse(await readFile(file, 'utf8'));
    manifest.name = 'trading agent · 私人工作台';
    manifest.description = '私人研究对话与持股实际成本';
    await writeFile(file, JSON.stringify(manifest));
  } else {
    const path = join(outDir, 'index.html');
    const html = await readFile(path, 'utf8');
    await writeFile(
      path,
      html.replace("connect-src 'none'", 'connect-src ' + receiptOrigin + '/v1/drop'),
    );
  }
  const script = join(outDir, 'mobile.js');
  await writeFile(script, '/*! qr 0.7.2\n' + license + '\n*/\n' + (await readFile(script, 'utf8')));
  const digest = createHash('sha256');
  const contents = await Promise.all(publicAssets.map((asset) => readFile(join(outDir, asset))));
  for (const body of contents) digest.update(body);
  digest.update(await readFile(join(source, 'worker.ts')));
  const revision = digest.digest('hex').slice(0, 20);
  const assetURLs = publicAssets.map((asset) =>
    !privateSite && ['mobile.css', 'mobile.js'].includes(asset) ? asset + '?v=' + revision : asset,
  );
  if (!privateSite) {
    const path = join(outDir, 'index.html');
    let html = await readFile(path, 'utf8');
    for (const name of ['mobile.css', 'mobile.js'])
      html = html.replace('./' + name + '"', './' + name + '?v=' + revision + '"');
    await writeFile(path, html);
  }
  await build({
    ...options,
    define: {
      MOBILE_ASSETS: JSON.stringify(assetURLs),
      MOBILE_REVISION: JSON.stringify(revision),
      MOBILE_PUBLIC: JSON.stringify(!privateSite),
      MOBILE_SHA256: JSON.stringify(
        await Promise.all(
          publicAssets.map(async (asset) =>
            createHash('sha256')
              .update(await readFile(join(outDir, asset)))
              .digest('hex'),
          ),
        ),
      ),
    },
    build: {
      outDir,
      emptyOutDir: false,
      target: 'es2022',
      lib: {
        entry: join(source, 'worker.ts'),
        name: 'MobileWorker',
        formats: ['iife'],
        fileName: () => 'mobile-worker.js',
      },
    },
  });
  await writeFile(join(outDir, '.nojekyll'), '');
  const assets = [...publicAssets, 'mobile-worker.js', '.nojekyll'].sort();
  if (JSON.stringify((await readdir(outDir)).sort()) !== JSON.stringify(assets))
    throw new Error('Unexpected file in mobile output');
  const scripts = await Promise.all(
    ['mobile.js', 'mobile-worker.js', 'index.html'].map((k) => readFile(join(outDir, k), 'utf8')),
  );
  if (
    scripts.some((text) =>
      /\/v1\/api|\/api\/|\/auth\?|DEEPSEEK_API_KEY|api\.deepseek\.com|localhost:|127\.0\.0\.1:|\/Users\/|[A-Z]:\\Users\\|sourceMappingURL=/.test(
        text,
      ),
    )
  )
    throw new Error('Unexpected desktop content in companion');
  if (
    scripts.some((s) => s.includes('/v1/take') || s.includes('clipboard.readText')) ||
    privateSite === scripts[0].includes(receiptOrigin) ||
    privateSite === scripts[2].includes(receiptOrigin + '/v1/drop') ||
    privateSite !== scripts[0].includes('/phone/ask') ||
    privateSite !== scripts[0].includes('/phone/alerts/invite') ||
    privateSite !== scripts[0].includes('/phone/alerts/receipt')
  )
    throw new Error('Mobile release separation failed');
  console.log(
    privateSite ? 'Private mobile app' : 'Mobile static app',
    revision,
    assets.length,
    'assets,',
    Object.keys(visible).length,
    'translations',
  );
}
await generate(false);
await generate(true);
