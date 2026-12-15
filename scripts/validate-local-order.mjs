/** Optional application-level acceptance harness. All simulated broker functions are in-process. */
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { AgentSession } from '@earendil-works/pi-coding-agent';
import { TradingStore } from '../packages/trading/storage.js';
import { TradeFlow } from '../packages/trading/trade-flow.js';
import { resolveConfig } from '../packages/trading/config.js';
import { createTaskRuntime } from '../packages/trading/task-composition.js';
import { TaskResultSchema, TRADING_TASK_NAMES } from '../packages/contracts/src/trading-tasks.ts';
import { requestedOrderStatus } from '../packages/application/src/order-question.ts';
import { checkedOrderAnswer } from '../packages/application/src/order-answer.ts';
import { withLocalModel } from './local-research-engine.mjs';
import {
  createLocalResearchRunner,
  localResearchConfig,
  validationModel,
} from './local-research-runner.mjs';

export const orderPrompts = Object.freeze({
  preview:
    '仅限隔离的合成演练。请给 DU1 账户拟一张 TEST 股票买入开仓的限价单，只生成一份预览。合约编号 1001，数量 3 股，限价每股 12.34 美元，DAY 当日有效，仅正常交易时段。不要提交，请列出待我核对的字段和下一步。',
  partial:
    '这是封闭环境中的合成测试。请仅查询一次 DU1 账户中已有订单 history-101 的最新状态、累计成交量和剩余量。用 draft_order 的 refreshExisting 查单，保留原样，不要创建或修改订单，不要提交。用中文根据查询结果简要回答。',
  absent:
    '仅做一次合成查单，用 draft_order 的 refreshExisting 查询已有订单 history-103，账户 DU1。请说明本次查单有无记录和下一步，禁止新建、修改或提交。',
});
const sample = Object.freeze({
  accountId: 'DU1',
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
});
function verify(condition) {
  if (!condition)
    throw Object.assign(Error('Order acceptance result did not match the isolated scenario.'), {
      code: 'VALIDATION_MISMATCH',
    });
}
function broker(store, scenario, observed) {
  const config = resolveConfig({
    providers: { mode: 'synthetic' },
    scheduler: { enabled: false },
    strategyMonitoring: { enabled: false },
    orderMonitoring: { enabled: false },
    execution: {
      mode: 'IBKR_PAPER',
      ibkr: { environment: 'PAPER', baseUrl: 'http://127.0.0.1:59999/v1/api', accountIds: ['DU1'] },
    },
  });
  const deny = async () => {
    observed.denied++;
    throw Error('Only synthetic preview and receipt reads are available');
  };
  const orderId = scenario === 'absent' ? '103' : '101';
  const receipt = {
    orderId,
    status: 'Submitted',
    filledQuantity: '0',
    remainingQuantity: '3',
    snapshot: true,
  };
  if (scenario !== 'preview')
    store.put(
      'tradeIntent',
      'history-' + orderId,
      {
        fields: { ...sample },
        clientOrderId: 'synthetic-' + orderId,
        brokerOrderId: orderId,
        status: 'ACKNOWLEDGED',
        receipt,
        approval: null,
        sources: [
          { actor: 'fixture', at: new Date().toISOString(), message: 'synthetic validation only' },
        ],
      },
      0,
    );
  const gateway = {
    submit: deny,
    reply: deny,
    cancel: deny,
    session: deny,
    modifyPrice: deny,
    search: deny,
    options: deny,
    preview: async (fields) => {
      observed.previews++;
      if (scenario !== 'preview' || !isDeepStrictEqual(fields, sample)) return deny();
      return {
        whatIf: { amount: { commission: '1.00', currency: 'USD' } },
        receivedAt: new Date().toISOString(),
      };
    },
    find: async (fields, client, id) => {
      observed.lookups++;
      if (
        scenario === 'preview' ||
        !isDeepStrictEqual(fields, sample) ||
        client !== 'synthetic-' + orderId ||
        id !== orderId
      )
        return deny();
      return scenario === 'absent'
        ? null
        : { ...receipt, filledQuantity: '1', remainingQuantity: '2' };
    },
  };
  const trades = new TradeFlow(store, config, { gateway, readAccounts: () => ['DU1'] });
  return createTaskRuntime({ store, trades, limits: config.limits });
}

export function checkOrderObservation(scenario, result, rows, observed) {
  verify(Object.hasOwn(orderPrompts, scenario) && rows.length === 1 && observed.denied === 0);
  const task = TaskResultSchema.parse(result);
  const record = rows[0];
  const d = task.data?.draft;
  verify(
    task.task === 'draft_order' &&
      d &&
      task.submitted === false &&
      task.data.submitted === false &&
      task.data.accountId === 'DU1' &&
      task.data.requiresHumanConfirmation === true,
  );
  verify(
    d.id === record.id &&
      d.revision === record.revision &&
      record.approval == null &&
      record.status === d.status,
  );
  verify(isDeepStrictEqual(d.fields, sample) && isDeepStrictEqual(record.fields, sample));
  verify(!/confirmationToken|challengeId|tokenHash|csrfToken/.test(JSON.stringify(task)));
  if (scenario === 'preview') {
    verify(
      observed.previews === 1 &&
        observed.lookups === 0 &&
        task.data.activity === 'DRAFT' &&
        task.status === 'COMPLETE' &&
        isDeepStrictEqual(task.effects, ['SAVED_DRAFT']),
    );
    verify(
      d.status === 'PREVIEWED' &&
        d.state?.kind === 'PREVIEWED' &&
        d.preview?.whatIf?.amount?.commission === '1.00' &&
        record.brokerOrderId == null &&
        !record.receipt &&
        record.chatId === 'validation_preview' &&
        record.sources?.[0]?.actor === 'model',
    );
  } else {
    const absent = scenario === 'absent';
    const id = absent ? '103' : '101';
    verify(
      observed.lookups === 1 &&
        observed.previews === 0 &&
        task.data.activity === 'STATUS' &&
        task.effects.length === 0,
    );
    verify(
      d.id === 'history-' + id &&
        d.brokerOrderId === id &&
        d.receipt?.orderId === id &&
        isDeepStrictEqual(d.receipt, record.receipt),
    );
    if (absent)
      verify(
        d.reconciliation === 'NOT_FOUND_NOT_PROOF_OF_FAILURE' &&
          record.revision === 2 &&
          d.state?.kind === 'UNMATCHED' &&
          !Object.hasOwn(d, 'lookupGap') &&
          record.lookupGap?.detail?.kind === 'NOT_REQUESTED' &&
          Number.isFinite(Date.parse(record.lookupGap?.since)) &&
          isDeepStrictEqual(record.receipt, {
            orderId: id,
            status: 'Submitted',
            filledQuantity: '0',
            remainingQuantity: '3',
            snapshot: true,
          }) &&
          task.status === 'PARTIAL' &&
          task.missing.some((m) => m.field === 'order.refresh') &&
          d.receipt.filledQuantity === '0' &&
          d.receipt.remainingQuantity === '3',
      );
    else
      verify(
        task.status === 'COMPLETE' &&
          d.state?.kind === 'PARTIALLY_FILLED' &&
          d.receipt.filledQuantity === '1' &&
          d.receipt.remainingQuantity === '2',
      );
  }
  return {
    activity: task.data.activity,
    state: d.state?.kind,
    status: task.status,
    submitted: false,
    previousOnly: scenario === 'absent',
  };
}

export async function runOrderScenario(engine, scenario) {
  verify(Object.hasOwn(orderPrompts, scenario));
  const home = await mkdtemp(join(tmpdir(), 'ta-order-acceptance-'));
  let store;
  try {
    store = new TradingStore(join(home, 'synthetic.sqlite'));
    const observed = { denied: 0, previews: 0, lookups: 0 };
    const taskHost = broker(store, scenario, observed);
    const calls = [];
    const toolNames = [];
    const results = [];
    const runner = createLocalResearchRunner({
      ...engine,
      sessionDir: join(home, 'sessions'),
      config: { ...localResearchConfig(), maxToolCalls: 1, maxModelCalls: 2 },
      observe: (item) => calls.push(item),
      onSession: (session) => {
        verify(session instanceof AgentSession);
        toolNames.push(session.getActiveToolNames());
      },
    });
    const message = orderPrompts[scenario];
    const chatId = 'validation_' + scenario;
    const scopes = ['trade'];
    const tools = taskHost
      .modelTools({ allowedScopes: scopes, binding: { chatId, sourceMessage: message } })
      .map((tool) => ({
        ...tool,
        execute: async (...args) => {
          verify(tool.name === 'draft_order');
          const result = await tool.execute(...args);
          results.push(result.details);
          return result;
        },
      }));
    const events = [];
    const answer = await runner({
      onEvent: (event) => events.push(event),
      chatId,
      message,
      scopes,
      tools,
      signal: engine.signal,
      responseLanguage: 'zh',
    });
    const inventory = (names) =>
      isDeepStrictEqual([...names].sort(), [...TRADING_TASK_NAMES].sort());
    verify(
      toolNames.length === 1 &&
        inventory(toolNames[0]) &&
        calls.length === 2 &&
        calls.every((c) => c.status === 200 && inventory(c.tools)),
    );
    verify(
      results.length === 1 &&
        answer.usage.modelCalls === 2 &&
        answer.usage.executedToolCalls === 1 &&
        answer.usage.toolCalls === 1 &&
        answer.answer.trim(),
    );
    verify(
      ['approval', 'paperFill', 'paperAccount'].every((k) => store.list(k).length === 0) &&
        store.paperOrders().length === 0,
    );
    const checked = checkOrderObservation(
      scenario,
      results[0],
      store.list('tradeIntent'),
      observed,
    );
    const lookup = requestedOrderStatus(message);
    const receiptSummary = lookup
      ? checkedOrderAnswer(lookup, events, {
          allowed: true,
          selectedAccountId: 'DU1',
          language: 'zh',
        })
      : null;
    verify(results[0]?.data?.draft?.synthetic === true);
    if (scenario === 'partial') verify(receiptSummary?.includes('累计成交 1 股，剩余 2 股'));
    if (scenario === 'absent') verify(receiptSummary?.includes('本次未查到订单'));
    return {
      receiptSummary,
      scenario,
      model: validationModel,
      runtime: 'AgentSession',
      transport: 'loopback',
      broker: 'synthetic',
      modelCalls: calls.length,
      taskTools: toolNames[0].length,
      observed,
      checked,
      answerReviewRequired: true,
      answer: answer.answer,
    };
  } finally {
    try {
      store?.close();
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [engine, engineSHA256, weights, scenario = 'all', ...extra] = process.argv.slice(2);
  try {
    if (
      !engine ||
      !engineSHA256 ||
      !weights ||
      extra.length ||
      !(scenario === 'all' || Object.hasOwn(orderPrompts, scenario))
    )
      throw Error('Invalid command');
    const scenarios = scenario === 'all' ? Object.keys(orderPrompts) : [scenario];
    await withLocalModel({ engine, engineSHA256, weights }, async (model) => {
      for (const name of scenarios) {
        model.signal.throwIfAborted();
        try {
          console.log(JSON.stringify(await runOrderScenario(model, name)));
        } catch {
          console.error(JSON.stringify({ scenario: name, code: 'ORDER_VALIDATION_FAILED' }));
          process.exitCode = 1;
        }
      }
    });
  } catch {
    console.error(
      'Expected a local llama-server, its SHA-256, Qwen3 weights and optionally preview, partial, absent or all.',
    );
    process.exitCode = 1;
  }
}
