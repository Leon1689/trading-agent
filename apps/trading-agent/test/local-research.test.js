import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomBytes, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  localModelBase,
  localCompletionPayload,
  localModelRequest,
  localResearchConfig,
  validationModel,
} from '../../../scripts/local-research-runner.mjs';
import {
  verifyModelFile,
  localServerArguments,
  expectedWeights,
} from '../../../scripts/local-research-engine.mjs';
import {
  checkFilingTask,
  validationFailure,
  runLocalComparison,
  exampleIssuers,
  syntheticFiling,
} from '../../../scripts/validate-local-research.mjs';
import { request, run, period, seller } from '../../../packages/trading/test/filing-fixture.js';
import { createPiSessionRunner } from '../../../packages/trading/pi-session-runtime.js';
import { createTaskRuntime } from '../../../packages/trading/task-composition.js';
import { TRADING_TASK_NAMES } from '../../../packages/contracts/src/trading-tasks.ts';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('local inference verification accepts only a loopback completion, an explicit digest and the deployed trading tool allowlist', async () => {
  const port = 40311;
  const url = localModelBase(port) + '/chat/completions';
  const value = {
    model: validationModel,
    messages: [{ role: 'user', content: 'private test message' }],
    stream: true,
    tools: [{ function: { name: 'research_market' } }],
  };
  const init = { method: 'POST', body: JSON.stringify(value) };
  const summary = localModelRequest(url, init, port);
  assert.deepEqual(summary.tools, ['research_market']);
  assert(!JSON.stringify(summary).includes('private test message'));
  for (const n of ['40311', 0, -10, 443, 1023, 65536, NaN, Infinity, 3456.8])
    assert.throws(() => localModelBase(n));
  for (const u of [
    url + '/more',
    url + '?key=1',
    url.replace('127.0.0.1', 'localhost'),
    url.replace('127.0.0.1', 'example.org'),
    url.replace('40311', '40312'),
  ])
    assert.throws(() => localModelRequest(u, init, port));
  for (const extra of [
    { stream: false },
    { model: 'other' },
    { tools: [...value.tools, ...value.tools] },
    { tools: [{ function: { name: 'submit' } }] },
    { tools: [{ function: { name: 'bash' } }] },
  ])
    assert.throws(() =>
      localModelRequest(url, { ...init, body: JSON.stringify({ ...value, ...extra }) }, port),
    );
  const file = fileURLToPath(import.meta.url);
  await verifyModelFile(
    file,
    createHash('sha256')
      .update(await readFile(file))
      .digest('hex'),
  );
  await assert.rejects(verifyModelFile(file, expectedWeights), /digest mismatch/);
  await assert.rejects(verifyModelFile('relative', expectedWeights));
  const args = localServerArguments({ port, keyFile: '/tmp/sample', weights: '/tmp/weights' });
  for (const v of [
    '--offline',
    '--no-ui',
    '--no-ui-mcp-proxy',
    '--no-slots',
    '--api-key-file',
    '--log-disable',
  ])
    assert(args.includes(v));
  assert.equal(args[args.indexOf('--host') + 1], '127.0.0.1');
  assert(!args.includes('--api-key'));
});
test('local validation cannot select an unregistered deployment model or introduce runtime config overrides', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'local-validation-host-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const sessionDir = join(root, 'session');
  const cfg = localResearchConfig();
  const runner = createPiSessionRunner(cfg, { sessionDir, env: { [cfg.apiKeyEnv]: 'synthetic' } });
  await assert.rejects(
    runner({ chatId: 'a', message: 'check' }),
    (e) => e.code === 'UNCONFIGURED' && /catalog/.test(e.message),
  );
  for (const extra of [
    { baseUrl: 'http://127.0.0.1:9900' },
    { selectedModel: {} },
    { apiKey: 'not-an-env-name' },
    { streamSimple: true },
  ])
    assert.throws(() => createPiSessionRunner({ ...cfg, ...extra }, { sessionDir }));
});
test('local comparison verifies both synthetic inputs, precise scenarios and risk ownership independently of generated text', async () => {
  const result = await run(request(exampleIssuers), (q) => syntheticFiling('market.filings', q));
  const r = checkFilingTask(result);
  assert.equal(r.companies[0].freeCashFlow, '18');
  assert.equal(r.companies[1].freeCashFlow, '-2');
  for (const change of [
    (v) => (v.data.filingReport.companies[0].mode = 'SEC_PUBLIC'),
    (v) => v.data.filingReport.companies[0].findings.push('CURRENT_COVERAGE_BELOW_ONE'),
    (v) => (v.data.filingReport.companies[1].ratios[6].value = '60.000000'),
    (v) => (v.submitted = true),
    (v) => (v.data.filingReport.requested.companies[0].valuation.marketCap = '20'),
  ]) {
    const v = structuredClone(result);
    change(v);
    assert.throws(() => checkFilingTask(v));
  }
  for (const q of [
    { ...period, ...seller, cik: '0000000010' },
    { ...period, ...seller, currency: 'CHF' },
    { ...period, ...seller, accession: '0000000001-25-000001' },
  ])
    await assert.rejects(syntheticFiling('market.filings', q));
  await assert.rejects(syntheticFiling('broker.accounts', {}));
});
test('isolated Pi SSE transport rehearsal uses the full ten tools and one synthetic task round trip without claiming real inference', async (t) => {
  const credential = randomBytes(32).toString('hex');
  const requests = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const piece of req) chunks.push(piece);
    const body = JSON.parse(Buffer.concat(chunks));
    requests.push({
      method: req.method,
      path: req.url,
      auth: req.headers.authorization === 'Bearer ' + credential,
      body,
    });
    const call = requests.length === 1;
    const first = call
      ? {
          role: 'assistant',
          tool_calls: [
            {
              index: 0,
              id: 'call_check',
              type: 'function',
              function: {
                name: 'research_market',
                arguments: JSON.stringify(request(exampleIssuers)),
              },
            },
          ],
        }
      : { role: 'assistant', content: 'Fixed transport response' };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const [delta, finish_reason] of [
      [first, null],
      [{}, call ? 'tool_calls' : 'stop'],
    ])
      res.write(
        'data: ' +
          JSON.stringify({
            id: 'fixture' + requests.length,
            object: 'chat.completion.chunk',
            created: 1,
            model: validationModel,
            choices: [{ index: 0, delta, finish_reason }],
          }) +
          '\n\n',
      );
    res.end('data: [DONE]\n\n');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const out = await runLocalComparison({
    port: server.address().port,
    key: credential,
    signal: AbortSignal.timeout(20000),
  });
  assert.equal(requests.length, 2);
  for (const q of requests) {
    assert.equal(q.method, 'POST');
    assert(q.auth);
    assert.equal(q.path, '/v1/chat/completions');
    assert.deepEqual(
      q.body.tools.map((x) => x.function.name).sort(),
      [...TRADING_TASK_NAMES].sort(),
    );
    assert(!JSON.stringify(q.body).includes(credential));
  }
  assert.equal(requests[0].body.messages.at(-1).role, 'system');
  assert.ok(requests[0].body.messages.at(-1).content.includes('请直接用简体中文作答'));
  assert.equal(requests[0].body.messages.at(-2).role, 'user');
  assert.equal(requests[1].body.messages.at(-1).role, 'tool');
  assert.ok(!JSON.stringify(requests[1].body.messages).includes('请直接用简体中文作答'));
  assert.equal(out.usage.modelCalls, 2);
  assert.equal(out.answer, 'Fixed transport response');
  assert(!JSON.stringify(out).includes(credential));
});

test('llama display preserves task schema identities and original execution limits for large arrays and text', async () => {
  let count = 0;
  const host = createTaskRuntime({
    providers: {
      request: async () => {
        count++;
        throw Error('No reads expected');
      },
    },
  });
  const tools = host.modelTools({ allowedScopes: ['market', 'compute'] });
  const raw = {
    messages: [{ role: 'user', content: 'maxItems stays literal' }],
    tools: tools.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters },
    })),
  };
  const before = structuredClone(raw);
  const adapted = localCompletionPayload(raw);
  assert.deepEqual(raw, before);
  assert.deepEqual(adapted.messages, before.messages);
  assert.deepEqual(
    adapted.tools.map((e) => e.function.name),
    [...TRADING_TASK_NAMES],
  );
  assert.match(JSON.stringify(adapted), /Required maxItems 20000/);
  assert.match(JSON.stringify(adapted), /Required maxLength 10000/);
  const research = adapted.tools.find((v) => v.function.name === 'research_market').function
    .parameters.properties;
  assert.equal(research.filingResearch.properties.companies.maxItems, 8);
  assert.deepEqual(
    research.filingResearch.properties.companies.items.properties.cik,
    raw.tools[0].function.parameters.properties.filingResearch.properties.companies.items.properties
      .cik,
  );
  const trial = await tools[0].execute('length-check', {
    question: 'X'.repeat(100001),
    filingResearch: request(exampleIssuers).filingResearch,
  });
  assert.equal(trial.isError, true);
  assert.equal(trial.details.error.code, 'INVALID_TASK_CONTRACT');
  assert.equal(count, 0);
});

test('local validation failure output discards model messages, arbitrary codes and raw errors', () => {
  const raw = {
    code: 'PROVIDER_ERROR',
    messages: ['private input'],
    apiKey: 'private value',
    usage: { modelCalls: 1, executedToolCalls: 0, details: 'private' },
  };
  assert.deepEqual(validationFailure(raw), {
    code: 'PROVIDER_ERROR',
    modelCalls: 1,
    executedToolCalls: 0,
  });
  assert.deepEqual(
    validationFailure({
      code: 'PRIVATE_TEXT',
      usage: { modelCalls: -1, executedToolCalls: 'secret' },
    }),
    { code: 'VALIDATION_FAILED', modelCalls: null, executedToolCalls: null },
  );
  assert(!JSON.stringify(validationFailure(new Error('private trace'))).includes('private'));
});

test('local model schema presentation references repeated regexes per tool without changing defaults, fields or server validation', async () => {
  const pattern = '^[A-Z]{2,8}\\d{12}[0-9]{7}$';
  const node = { type: 'string', pattern };
  const tool = (name) => ({
    type: 'function',
    function: {
      name,
      description: 'hint',
      parameters: {
        type: 'object',
        properties: {
          one: node,
          two: { ...node },
          pattern: { type: 'string', default: 'literal' },
        },
        required: ['one', 'two'],
        additionalProperties: false,
      },
    },
  });
  const input = { tools: [tool('research_market'), tool('research_prediction')] };
  const projected = localCompletionPayload(input);
  for (const entry of projected.tools) {
    assert.equal(entry.function.description.split(pattern).length, 2);
    assert.match(entry.function.description, /R1=/);
    assert.equal(entry.function.parameters.properties.one.description, 'R1');
    assert.equal(entry.function.parameters.properties.two.description, 'R1');
    assert.equal(entry.function.parameters.properties.pattern.default, 'literal');
    assert.deepEqual(entry.function.parameters.required, ['one', 'two']);
    assert.equal(entry.function.parameters.additionalProperties, false);
  }
  assert.equal(input.tools[0].function.parameters.properties.one.pattern, pattern);
  const runtime = createTaskRuntime({
    providers: { request: () => assert.fail('No requests expected') },
  });
  const task = runtime.modelTools({ allowedScopes: ['market', 'compute'] })[0];
  const body = request(exampleIssuers);
  body.filingResearch.companies = body.filingResearch.companies.map((q) => ({
    ...q,
    cik: 'not-a-CIK',
  }));
  const fail = await task.execute('malformed-id', body);
  assert.equal(fail.details.error.code, 'INVALID_TASK_CONTRACT');
});

test('local model schema pattern references remain scoped when tools share schema instances', () => {
  const pattern = '^[a-zA-Z]{5,10}\\d{6}[0-9]{5}$';
  const shared = { type: 'string', pattern, maxLength: 45 };
  const input = {
    tools: ['research_market', 'research_prediction'].map((name, i) => ({
      function: {
        name,
        parameters: {
          type: 'object',
          properties: {
            ...(i ? { tag: { type: 'string', pattern: '^[a-zA-Z]{2,6}\\d{5}[0-9]{7}$' } } : {}),
            shared,
          },
        },
      },
    })),
  };
  const copy = localCompletionPayload(input);
  for (const [index, tool] of copy.tools.entries()) {
    const owner = 'R' + (index + 1);
    assert.ok(tool.function.description.includes(owner + '=' + pattern));
    const schema = tool.function.parameters.properties.shared;
    assert.equal(schema.description, owner + ' Required maxLength 45.');
    assert.equal(schema.pattern, undefined);
  }
  assert.equal(shared.pattern, pattern);
  assert.equal(shared.maxLength, 45);
});

test('local template keeps every SDK message verbatim after an empty tool-only system prompt', () => {
  const first = {
    role: 'system',
    content: 'Only PAPER via authenticated human confirmation; no LIVE',
  };
  const user = { role: 'user', content: 'Use the saved language, preserve 12.3400 USD' };
  const memory = { role: 'system', content: 'Current user request takes precedence.' };
  const tools = [
    { function: { name: 'research_market', parameters: { type: 'object', properties: {} } } },
  ];
  const original = { tools, messages: [first, user, memory] };
  const before = structuredClone(original);
  const out = localCompletionPayload(original);
  assert.deepEqual(original, before);
  assert.deepEqual(out.messages[0], { role: 'system', content: '' });
  assert.deepEqual(out.messages.slice(1), before.messages);
  assert.deepEqual(out.tools, before.tools);
  for (const body of [
    { tools: [], messages: [first, user] },
    { tools, messages: [user] },
  ])
    assert.deepEqual(localCompletionPayload(body), body);
});
