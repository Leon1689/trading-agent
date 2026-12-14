import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { researchFollowInput } from '../src/features/chat/research-follow-input.ts';
const source = { kind: 'PORTFOLIO', id: 'synthetic-source', version: 1 };
const values = {
  capital: '10000',
  participation: '50.07',
  reserve: '100',
  fee: '1',
  minimum: '1',
  cash: '8000',
  maxAge: '3600',
  asOf: '2026-12-08T00:00:00Z',
  source: 'EXPLICIT_SYNTHETIC',
  positions: 'AAA,40,100.01\nBBB,0,200',
  currencyReviewed: 'on',
  complete: 'on',
  obligations: 'on',
};
function form(input = values) {
  const f = new FormData();
  for (const [key, value] of Object.entries(input)) f.set(key, value);
  return f;
}
test('proportional research accepts explicit precision and never supplies an account or investment defaults', () => {
  const result = researchFollowInput(form(), source, ['portfolio', 'compute']);
  assert.equal(result.capitalMinor, '1000000');
  assert.equal(result.participationBps, 5007);
  assert.equal(result.snapshot.positions[0].priceMinor, '10001');
  assert.equal(result.snapshot.authority, 'USER_SUPPLIED_RESEARCH');
  assert.equal(Object.hasOwn(result.snapshot, 'accountId'), false);
  for (const key of Object.keys(values))
    assert.throws(
      () => researchFollowInput(form({ ...values, [key]: '' }), source, ['portfolio', 'compute']),
      key,
    );
});
test('proportional form rejects partial shares, duplicate targets, future syntax and unsupported monetary precision', () => {
  for (const change of [
    { participation: '0' },
    { participation: '100.01' },
    { participation: '1.001' },
    { capital: '1e5' },
    { cash: '-1' },
    { positions: 'AAA,1.5,100' },
    { positions: 'AAA,1,100\nAAA,0,100' },
    { positions: 'AAA,1,0' },
    { asOf: '2026-12-08' },
    { maxAge: '86401' },
    { maxAge: '0' },
  ])
    assert.throws(() =>
      researchFollowInput(form({ ...values, ...change }), source, ['portfolio', 'compute']),
    );
});
let vite;
let view;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  view = (await vite.ssrLoadModule('/src/features/chat/ResearchFollow.tsx')).ResearchFollow;
});
after(async () => {
  await vite?.close();
});
const client = {
  write: () => assert.fail('unexpected write'),
  get: () => assert.fail('unexpected read'),
};
test('research sharing remains collapsed without fetching or exporting private information on render', () => {
  const html = renderToStaticMarkup(
    createElement(view, { source, client, scopes: ['portfolio', 'compute'] }),
  );
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /研究分享与比例跟踪/);
  assert.doesNotMatch(html, /计算并保存|导出研究分享|checked=/);
});
test('research controls require a valid immutable source and a separate portfolio scope', () => {
  for (const invalid of [{}, { ...source, version: 0 }]) {
    const html = renderToStaticMarkup(
      createElement(view, { source: invalid, client, scopes: ['portfolio'] }),
    );
    assert.match(html, /来源版本无法核验/);
    assert.doesNotMatch(html, /<button/);
  }
  const html = renderToStaticMarkup(
    createElement(view, { source, client, scopes: ['compute', 'trade'] }),
  );
  assert.match(html, /私人策略资料授权/);
  assert.doesNotMatch(html, /<button/);
});
