import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync, statSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  deepSeekOptions,
  deepSeekProfile,
  checkDeepSeekKey,
  researchHome,
  validateDesk,
} from '../../../scripts/deepseek-workbench.mjs';
import { resolveConfig } from '../../../packages/trading/config.js';
import { orderHome } from '../../../scripts/ibkr-paper-orders.mjs';

function temp(t) {
  const home = mkdtempSync(join(tmpdir(), 'model-workbench-'));
  t.after(() => rmSync(home, { force: true, recursive: true }));
  return home;
}

test('research and PAPER effective configs opt in separately, refuse LIVE, unattended activity and tool escalation', () => {
  const research = resolveConfig(deepSeekProfile());
  validateDesk(research);
  assert.equal(research.execution.mode, 'READ_ONLY');
  assert.equal(research.providers.ibkr, undefined);
  assert.equal(research.pi.provider, 'deepseek');
  assert.equal(research.pi.model, 'deepseek-flash');
  assert.equal(research.providers.sec.enabled, true);
  const paper = resolveConfig(deepSeekProfile('DU1'));
  validateDesk(paper, 'DU1');
  assert.equal(paper.execution.ibkr.environment, 'PAPER');
  assert.deepEqual(paper.execution.ibkr.accountIds, ['DU1']);
  assert.equal(paper.providers.ibkr.paperOnly, true);
  assert.throws(() => validateDesk(paper, 'DU2'));
  assert.throws(() => deepSeekProfile('U1'));
  assert.throws(() => validateDesk(paper));
  for (const patch of [
    { scheduler: { enabled: true } },
    { strategyMonitoring: { enabled: true } },
    { orderMonitoring: { enabled: true } },
    { computer: { shell: { enabled: true } } },
    { execution: paper.execution },
    { pi: { enabled: false } },
  ]) {
    assert.throws(() => validateDesk({ ...research, ...patch }));
  }
  for (const flags of [
    ['--paper', '--paper'],
    ['--allow-price-change'],
    ['--buy-draft'],
    ['--live'],
    ['--key'],
    ['--base-url'],
  ])
    assert.throws(() => deepSeekOptions(flags));
  assert.deepEqual(deepSeekOptions(['--open', '--keychain']), {
    open: true,
    keychain: true,
    paper: false,
  });
});
test('a terminal login password or malformed key is not tried and does not appear in errors', () => {
  for (const raw of [
    'password',
    ' ',
    undefined,
    null,
    'short',
    'not a provider key',
    randomBytes(28).toString('hex'),
  ]) {
    assert.throws(
      () => checkDeepSeekKey(raw),
      (e) => e.code === 'KEY_FORMAT' && e.message === 'KEY_FORMAT',
    );
  }
  const mock = ['sk', randomBytes(16).toString('hex')].join('-');
  assert.equal(checkDeepSeekKey(mock), mock);
});
test('private study home stays separate and refuses config overlays and linked ledgers', (t) => {
  const root = temp(t);
  const home = researchHome(root);
  assert.equal(statSync(home).mode & 0o077, 0);
  assert.notEqual(home, orderHome(root, 'DU1'));
  const other = join(root, 'other');
  mkdirSync(other);
  symlinkSync(other, join(home, 'sessions'));
  assert.throws(() => researchHome(root));
  const fresh = temp(t);
  writeFileSync(join(researchHome(fresh), 'config.json'), '{}');
  assert.throws(() => researchHome(fresh));
});
test('cold standalone launch advertises DeepSeek, never sends a prompt and never persists the synthetic credential', (t) => {
  const home = temp(t);
  const code = [
    "import {openDeepSeekDesk} from './scripts/deepseek-workbench.mjs';",
    "import {readdirSync,readFileSync} from 'node:fs';import {join} from 'node:path';import assert from 'node:assert/strict';",
    "const net=fetch;let calls=0;globalThis.fetch=(...args)=>{if(new URL(args[0]).hostname!=='127.0.0.1'){calls++;throw Error('No remote access allowed')};return net(...args)};",
    'const app=await openDeepSeekDesk([]);',
    "try{const url=new URL(app.url);assert.equal(url.hostname,'127.0.0.1');const auth=await fetch(url,{redirect:'manual'});assert.equal(auth.status,303);",
    "const headers={cookie:auth.headers.get('set-cookie').split(';')[0]};const b=await (await fetch(url.origin+'/api/bootstrap',{headers})).json();",
    "assert.equal(b.data.capabilities.chat.model,'deepseek-flash');assert.equal(b.data.capabilities.chat.enabled,true);assert(!JSON.stringify(b).includes(process.env.DEEPSEEK_API_KEY));assert.equal(app.paper,false);",
    '}finally{await app.close()};assert.equal(calls,0);',
    'for(const f of readdirSync(process.env.HOME,{recursive:true,withFileTypes:true})){if(f.isFile())assert(!readFileSync(join(f.parentPath,f.name)).includes(process.env.DEEPSEEK_API_KEY))}',
  ].join('\n');
  const out = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    env: {
      HOME: home,
      TMPDIR: home,
      PATH: process.env.PATH,
      DEEPSEEK_API_KEY: ['sk', randomBytes(16).toString('hex')].join('-'),
    },
    cwd: new URL('../../../', import.meta.url),
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(out.status, 0, 'Isolated cold start, capability or non-persistence check failed');
  assert.ok(!out.stdout.includes('/auth?'));
});

test('the installed DeepSeek profile uses the PI provider HTTP protocol through tool completion and follow-up without disclosing local paths', async (t) => {
  const home = temp(t);
  const modelCredential = ['sk', randomBytes(18).toString('hex')].join('-');
  const { createStandaloneRuntime } = await import('../runtime.js');
  const { filingSample, period } = await import('../../../packages/trading/test/filing-fixture.js');
  const { index, facts } = filingSample({ ...period, symbol: 'AAPL', cik: '0000320193' });
  const prompts = [];
  const network = [];
  // Intercept the HTTP boundary in this isolated test process. No fallback to an external server.
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const u = new URL(url);
    network.push(u.hostname);
    if (u.hostname === 'data.sec.gov') {
      assert.equal(init.method, 'GET');
      assert.equal(new Headers(init.headers).has('authorization'), false);
      if (u.pathname === '/submissions/CIK0000320193.json') return Response.json(index);
      if (u.pathname === '/api/xbrl/companyfacts/CIK0000320193.json') return Response.json(facts);
      throw new Error('Unexpected sample feed');
    }
    if (u.href !== 'https://api.deepseek.com/chat/completions' || init.method !== 'POST')
      throw new Error('Unexpected HTTP operation');
    assert.ok(new Headers(init.headers).get('authorization') === 'Bearer ' + modelCredential);
    const q = JSON.parse(init.body);
    prompts.push(q);
    assert.ok(prompts.length <= 3);
    const call = prompts.length === 1;
    const text = prompts.length === 2 ? '合成年度报告已读取。' : '跟进合成讨论。';
    const delta = call
      ? {
          role: 'assistant',
          tool_calls: [
            {
              index: 0,
              id: 'call_simulated_report',
              type: 'function',
              function: {
                name: 'research_market',
                arguments: JSON.stringify({
                  question: '演示年报',
                  companyBrief: { symbol: 'AAPL', view: 'ANNUAL' },
                }),
              },
            },
          ],
        }
      : { role: 'assistant', content: text };
    const chunks = [
      [delta, null],
      [{}, call ? 'tool_calls' : 'stop'],
    ].map(
      ([part, finish_reason]) =>
        'data: ' +
        JSON.stringify({
          id: 'isolated-' + prompts.length,
          model: q.model,
          object: 'chat.completion.chunk',
          created: 1,
          choices: [{ index: 0, delta: part, finish_reason }],
        }) +
        '\n\n',
    );
    return new Response(chunks.join('') + 'data: [DONE]\n\n', {
      headers: { 'content-type': 'text/event-stream' },
    });
  });
  const runtime = await createStandaloneRuntime({
    home,
    config: deepSeekProfile(),
    modelCredential,
    personalJournal: true,
  });
  t.after(() => runtime.close());
  const scopes = ['market', 'compute', 'predict'];
  const turn = (message) =>
    runtime.runner({
      chatId: 'isolated-followup',
      tools: runtime.service.taskRuntime.modelTools({ allowedScopes: scopes }),
      message,
      scopes,
    });
  const first = '帮我看苹果公司年报。';
  assert.equal((await turn(first)).answer, '合成年度报告已读取。');
  assert.equal((await turn('继续讨论，不用再查询。')).answer, '跟进合成讨论。');
  assert.deepEqual(network, [
    'api.deepseek.com',
    'data.sec.gov',
    'data.sec.gov',
    'api.deepseek.com',
    'api.deepseek.com',
  ]);
  assert.ok(
    prompts[1].messages.some((m) => m.role === 'tool' && m.content.includes('filingReport')),
  );
  assert.ok(JSON.stringify(prompts[2].messages).includes(first));
  for (const q of prompts) {
    assert.equal(q.tools.length, 10);
    assert.equal(q.model, 'deepseek-flash');
    assert.ok(q.stream);
    for (const secret of [
      home,
      process.cwd(),
      modelCredential,
      '/node_modules/@earendil-works/',
      '/auth?token=',
    ])
      assert.ok(!JSON.stringify(q).includes(secret), 'unwanted local metadata');
  }
});
