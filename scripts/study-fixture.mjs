import assert from 'node:assert/strict';
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai/utils/event-stream';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../apps/trading-agent/runtime.js';

import { createPiSessionRunner } from '../packages/trading/pi-session-runtime.js';
import { createProviders } from '../packages/trading/providers.js';
import { deepSeekProfile } from './deepseek-workbench.mjs';
import { readLatestFiling } from '../packages/infrastructure/src/sec-latest.ts';
import { filingSample, period } from '../packages/trading/test/filing-fixture.js';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const field = (page, name) => page.locator('[name="' + name + '"]');
const fill = async (page, values) => {
  for (const [k, v] of Object.entries(values)) await field(page, k).fill(v);
};
const width = async (page) =>
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'no horizontal overflow',
  );
const call = (id, name, args) => ({ type: 'toolCall', id, name, arguments: args });
const costScenario = {
  currency: 'USD',
  shares: '100',
  nominalCost: '20000',
  optionCash: {
    openingNet: '0',
    shortSales: '500',
    shortBuybacks: '50',
    longBuys: '300',
    longSales: '400',
    optionFees: '10',
  },
};
const userQuestion = '基于合成样本，帮我查苹果公司的年报。';
const script = () => [
  [
    call('sec-query', 'research_market', {
      question: userQuestion,
      companyBrief: { symbol: 'AAPL', view: 'ANNUAL' },
    }),
  ],
  '**年度报告 · 合成数据**\n\n| 指标 | 金额 |\n|---|---:|\n| 净利润 | 20 USD |\n| 经营现金流 | 30 USD |\n\n数据仅用于界面测试。',
  [call('stock-query', 'assess_position', { symbol: 'AAPL', costScenario })],
  '试算后个人成本为每股 **194.60 美元**。没有访问真实账户。',
  '上一个问题是每股成本，这是合成讨论。',
  [call('actual-display', 'assess_position', { symbol: 'AAPL', showStockCost: true })],
  '请查看苹果的本机成本卡。我收不到个人账本金额。',
  [call('empty-display', 'assess_position', { symbol: 'MSFT', showStockCost: true })],
  '请查看微软的本机成本卡。如果尚未记录，可以先核对期初数据。',
  '这两家公司使用相互独立的个人账本记录。',
];
function transport(requests) {
  const list = script();
  return (model, context) => {
    requests.push(structuredClone(context));
    const next = list.shift();
    assert.ok(next);
    const stream = createAssistantMessageEventStream();
    const answer = {
      role: 'assistant',
      model: model.id,
      provider: model.provider,
      api: model.api,
      timestamp: Date.now(),
      content: typeof next === 'string' ? [{ type: 'text', text: next }] : next,
      stopReason: typeof next === 'string' ? 'stop' : 'toolUse',
      usage: {
        input: 1,
        output: 1,
        totalTokens: 2,
        cacheRead: 0,
        cacheWrite: 0,
        cost: { input: 0, output: 0, total: 0, cacheRead: 0, cacheWrite: 0 },
      },
    };
    queueMicrotask(() => {
      stream.push({ type: 'start', partial: { ...answer, content: [] } });
      stream.push({ type: 'done', reason: answer.stopReason, message: answer });
      stream.end(answer);
    });
    return stream;
  };
}
async function openBook(page, observe = async () => {}) {
  await button(page.getByRole('navigation'), '持仓简报').click();
  await button(page, '管理持股和期权收支').click();
  await page.locator('.stock-basis summary').click();
  await fill(page, {
    basisTicker: 'AAPL',
    basisShares: '100',
    basisTotal: '20000',
    basisNet: '445',
    basisDate: '2025-01-02',
    basisThrough: '2025-01-01',
    basisSource: 'private-ledger-test-ref',
  });
  await button(page, '预览个人成本').click();
  await page.locator('.stock-basis .stock-cost-card').getByText('195.55').waitFor();
  for (const n of ['basisReviewed', 'basisCovered']) await field(page, n).check();
  await button(page, '保存到个人账本').click();
  await field(page, 'accountId')
    .filter({ visible: true })
    .and(page.locator('#stock-ledger select'))
    .selectOption('PERSONAL-USD');
  await page.getByRole('checkbox', { name: /我已核对这一版本账本/ }).check();
  await button(page, '人工确认账本归属').click();
  await page.locator('.stock-cost-panel').getByText('195.55').waitFor();
  await observe('195.55');
  const details = page.locator('.long-options');
  await details.locator('summary').click();
  await details.getByRole('checkbox').check();
  await field(details, 'longSide').selectOption('BUY_OPEN');
  await fill(details, {
    longContract: 'private-contract-test',
    longDate: '2025-01-03',
    longContracts: '2',
    longTotal: '300',
    longFees: '2',
    longEvent: 'long-test-id',
    longSource: 'private-long-test-ref',
  });
  await button(details, '预览期权收支').click();
  await details.getByText(/-302\.00/).waitFor();
  for (const n of ['longActual', 'longReviewed']) await field(details, n).check();
  await button(details, '确认记录期权收支').click();
  await button(page, '确认新账本版本的归属').waitFor();
  await page.getByRole('checkbox', { name: /我已核对这一版本账本/ }).check();
  await button(page, '确认新账本版本的归属').click();
  await page.locator('.stock-cost-panel').getByText('198.57').waitFor();
  await observe('198.57');
  await button(page, '隐藏金额').click();
  assert.equal(await page.locator('.stock-cost-card').count(), 0);
  await button(page, '显示金额').click();
  await page.locator('.stock-cost-panel').getByText('198.57').waitFor();
  await width(page);
  await button(page.getByRole('navigation'), '对话').click();
}

export async function makeStudy(root, requests, operations) {
  const config = deepSeekProfile();
  const runner = createPiSessionRunner(config.pi, {
    sessionDir: join(root, 'sessions'),
    cwd: root,
    env: { DEEPSEEK_API_KEY: 'local-dummy-test-key' },
    streamSimple: transport(requests),
  });
  const { index, facts } = filingSample({ ...period, symbol: 'AAPL', cik: '0000320193' });
  const runtime = await createStandaloneRuntime({
    config,
    runner,
    home: join(root, 'desk'),
    personalJournal: true,
    providers: {
      ...createProviders(config.providers, {
        env: {},
        fetchImpl: async () => {
          throw Error('No external access');
        },
      }),
      async request(op, input) {
        operations.push(op);
        if (op !== 'market.companyBrief')
          throw Object.assign(Error('unconfigured'), { code: 'UNCONFIGURED' });
        const row = await readLatestFiling(
          { get: async (_src, path) => (path.includes('submissions') ? index : facts) },
          input,
        );
        return { ...row, mode: 'synthetic', source: 'synthetic-sec' };
      },
    },
  });
  return runtime;
}
export { openBook, userQuestion, button, width, field, fill };
