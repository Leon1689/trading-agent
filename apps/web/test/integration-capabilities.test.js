import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { integrationCapabilities } from '../../../packages/application/src/integration-capabilities.ts';
let vite;
let Component;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ IntegrationCapabilities: Component } = await vite.ssrLoadModule(
    '/src/app/IntegrationCapabilities.tsx',
  ));
});
after(async () => {
  await vite?.close();
});
test('settings show adapter scope, unverified configuration and unsupported operations without an execution control', () => {
  const items = integrationCapabilities({
    sourceMode: 'live',
    fmp: true,
    alpaca: false,
    ibkrRead: true,
    prediction: true,
    syntheticOperations: [],
    executionMode: 'IBKR_PAPER',
    paperConfigured: true,
  });
  const html = renderToStaticMarkup(createElement(Component, { items }));
  assert.match(html, /有配置，连接未验收/);
  assert.match(html, /未配置/);
  assert.match(html, /人工确认撤单/);
  assert.match(html, /本应用未接入的操作/);
  assert.match(html, /换汇/);
  assert.match(html, /Human in the loop/);
  assert.doesNotMatch(html, /<button|<input|confirmationToken|apiKeyEnv/);
});
