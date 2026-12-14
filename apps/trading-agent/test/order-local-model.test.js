import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { runOrderScenario, orderPrompts } from '../../../scripts/validate-local-order.mjs';
import { TRADING_TASK_NAMES } from '../../../packages/contracts/src/trading-tasks.ts';
import { validationModel } from '../../../scripts/local-research-runner.mjs';

const terms = {
  symbol: 'TEST',
  assetClass: 'STOCK',
  currency: 'USD',
  side: 'BUY',
  positionEffect: 'OPEN',
  quantity: 3,
  type: 'LIMIT',
  limitPrice: '12.34',
  timeInForce: 'DAY',
  session: 'REGULAR',
  conid: 1001,
};
const draft = { accountId: 'DU1', intent: terms };
const query = { accountId: 'DU1', draftId: 'history-101', refreshExisting: true };
async function simulatedModel(t, input, tool = 'draft_order') {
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
    const call = requests.length % 2 === 1;
    const first = call
      ? {
          role: 'assistant',
          tool_calls: [
            {
              index: 0,
              id: 'call_synthetic',
              type: 'function',
              function: {
                name: tool,
                arguments: JSON.stringify(input),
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

  return {
    requests,
    engine: { key: credential, port: server.address().port, signal: AbortSignal.timeout(30000) },
  };
}
for (const [scenario, request] of [
  ['preview', draft],
  ['partial', query],
  ['absent', { ...query, draftId: 'history-103' }],
]) {
  test(
    'isolated Pi order harness validates the ' +
      scenario +
      ' tool and synthetic broker independently of model wording',
    async (t) => {
      const { engine, requests } = await simulatedModel(t, request);
      const result = await runOrderScenario(engine, scenario);
      assert.equal(requests.length, 2);
      assert.equal(result.answerReviewRequired, true);
      assert.equal(result.broker, 'synthetic');
      assert.equal(result.checked.submitted, false);
      assert.equal(result.checked.previousOnly, scenario === 'absent');
      assert.equal(result.observed.previews, scenario === 'preview' ? 1 : 0);
      assert.equal(result.observed.lookups, scenario === 'preview' ? 0 : 1);
      assert.equal(result.observed.denied, 0);
      assert.equal(result.checked.activity, scenario === 'preview' ? 'DRAFT' : 'STATUS');
      assert.equal(result.checked.status, scenario === 'absent' ? 'PARTIAL' : 'COMPLETE');
      assert.equal(result.answer, 'Fixed transport response');
      if (scenario === 'preview') assert.equal(result.receiptSummary, null);
      else {
        assert.match(result.receiptSummary, /合成测试/);
        assert.match(
          result.receiptSummary,
          scenario === 'partial'
            ? /部分成交。累计成交 1 股，剩余 2 股/
            : /未查到订单.*避免重复提交/,
        );
      }
      for (const q of requests) {
        assert.equal(q.method, 'POST');
        assert.equal(q.path, '/v1/chat/completions');
        assert.equal(q.auth, true);
        assert.deepEqual(
          q.body.tools.map((v) => v.function.name).sort(),
          [...TRADING_TASK_NAMES].sort(),
        );
        assert.ok(!JSON.stringify(q.body).includes(engine.key));
        assert.doesNotMatch(
          JSON.stringify(q.body.messages),
          /confirmationToken|challengeId|tokenHash/,
        );
      }
      const entries = requests[0].body.messages;
      assert.ok(
        entries.some(
          (v) => v.role === 'user' && JSON.stringify(v.content).includes(orderPrompts[scenario]),
        ),
      );
      const hint = entries.at(-1);
      assert.equal(hint.role, 'system');
      if (scenario === 'preview') assert.match(hint.content, /股票禁止/);
      else assert.ok(hint.content.includes(JSON.stringify(request)));
    },
  );
}
test('isolated order harness rejects tool attempts carrying changed terms, unsupported actions or no receipt match', async (t) => {
  for (const [bad, tool] of [
    [{ ...draft, intent: { ...terms, quantity: 4 } }],
    [{ ...draft, confirm: true }],
    [{ ...draft, accountId: 'DU2' }],
    [query],
    [{ question: 'wrong tool' }, 'research_market'],
  ]) {
    const { engine } = await simulatedModel(t, bad, tool);
    await assert.rejects(runOrderScenario(engine, 'preview'));
  }
  await assert.rejects(runOrderScenario({}, '__proto__'));
});
