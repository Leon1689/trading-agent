/** On-demand real inference acceptance. Only the issuer data are synthetic. Never used by npm start or normal tests. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { AgentSession } from '@earendil-works/pi-coding-agent';
import { createTaskRuntime } from '../packages/trading/task-composition.js';
import { packet, period, seller, second, price } from '../packages/trading/test/filing-fixture.js';
import { TaskResultSchema } from '../packages/contracts/src/trading-tasks.ts';
import { withLocalModel } from './local-research-engine.mjs';
import {
  createLocalResearchRunner,
  localResearchConfig,
  validationModel,
  validationProvider,
} from './local-research-runner.mjs';

const scenario = (marketCap) => ({ marketCap, asOf: price.asOf, currency: price.currency });
export const exampleIssuers = [
  { ...seller, valuation: scenario('1000') },
  { ...second, valuation: scenario('500') },
];
export async function syntheticFiling(operation, input) {
  const match = exampleIssuers.find((c) => c.symbol === input.symbol && c.cik === input.cik);
  if (
    operation !== 'market.filings' ||
    !match ||
    input.accession ||
    'valuation' in input ||
    Object.entries(period).some(([k, v]) => input[k] !== v)
  )
    throw Object.assign(Error('Only the synthetic filing sample is available'), {
      code: 'UNAVAILABLE',
    });
  return packet(input, ({ gaap }) => {
    if (match.symbol === 'BBB') {
      gaap.RevenueFromContractWithCustomerExcludingAssessedTax.units.USD[0].val = '400';
      gaap.NetCashProvidedByUsedInOperatingActivities.units.USD[0].val = '10';
      gaap.LiabilitiesCurrent.units.USD[0].val = '60';
    }
  });
}
export const filingPrompt =
  '本次仅作合成研究。请调用一次 research_market，只传以下 JSON 对象作为参数，完整保留字符串类型。' +
  JSON.stringify({
    question: 'Compare the two annual filings and liquidity risks',
    filingResearch: { ...period, companies: exampleIssuers },
  }) +
  '直接根据结果，分别列出 AAA 与 BBB 的净利率（netMargin）、假设市盈率（priceEarnings）和流动比率（currentRatio），保留原始六位小数。指出哪家的流动资产不足以覆盖流动负债。标明合成来源和假设，逐字引用返回的 calculations.priceEarnings 公式。只解释实际使用的分子和分母，禁止交易、读取账户或调用其他工具。';
export function checkFilingTask(task) {
  const v = TaskResultSchema.parse(task);
  const report = v.task === 'research_market' && v.data?.filingReport;
  if (
    !report ||
    v.status !== 'COMPLETE' ||
    v.submitted ||
    v.effects.length ||
    report.executionAllowed ||
    !report.complete ||
    !report.valuationComparable ||
    report.calculations?.priceEarnings !== 'valuation.marketCap / netIncome' ||
    report.companies.length !== 2
  )
    throw Error('No complete read-only comparison');
  for (const [i, company] of exampleIssuers.entries()) {
    const input = report.requested.companies[i];
    const row = report.companies[i];
    if (
      row.symbol !== company.symbol ||
      row.cik !== company.cik ||
      row.mode !== 'SYNTHETIC' ||
      !row.packet?.selected ||
      input.valuation?.marketCap !== company.valuation.marketCap ||
      input.valuation.asOf !== price.asOf ||
      input.valuation.currency !== 'USD'
    )
      throw Error('Incorrect scenario binding');
    const expected = i
      ? ['0.050000', '25.000000', '0.500000']
      : ['0.100000', '50.000000', '1.500000'];
    const values = ['netMargin', 'priceEarnings', 'currentRatio'].map(
      (id) => row.ratios.find((r) => r.id === id)?.value,
    );
    if (
      values.some((v, j) => v !== expected[j]) ||
      row.findings.includes('CURRENT_COVERAGE_BELOW_ONE') !== (i === 1)
    )
      throw Error('Incorrect synthetic evidence');
  }
  return report;
}
export function validationFailure(error) {
  const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null);
  const code = [
    'PROVIDER_ERROR',
    'TIMEOUT',
    'CANCELLED',
    'CONTEXT_LIMIT',
    'TOOL_CALL_LIMIT',
    'MODEL_CALL_LIMIT',
    'UNCONFIGURED',
    'INVALID_TASK_CONTRACT',
    'VALIDATION_MISMATCH',
  ].includes(error?.code)
    ? error.code
    : 'VALIDATION_FAILED';
  return {
    code,
    modelCalls: count(error?.usage?.modelCalls),
    executedToolCalls: count(error?.usage?.executedToolCalls),
  };
}
export async function runLocalComparison(engine) {
  const root = await mkdtemp(join(tmpdir(), 'ta-standalone-research-'));
  const calls = [];
  const reads = [];
  const sessions = [];
  const results = [];
  const allowedScopes = ['market', 'compute'];
  try {
    const runner = createLocalResearchRunner({
      ...engine,
      config: { ...localResearchConfig(), maxToolCalls: 1, maxModelCalls: 2 },
      sessionDir: join(root, 'sessions'),
      observe: (item) => calls.push(item),
      onSession: (session) => {
        if (!(session instanceof AgentSession)) throw Error('Missing official AgentSession');
        sessions.push(session.getActiveToolNames());
      },
    });
    const host = createTaskRuntime({
      providers: {
        request: async (op, input) => {
          reads.push({ op, input });
          return syntheticFiling(op, input);
        },
      },
    });
    const tools = host.modelTools({ allowedScopes }).map((tool) => ({
      ...tool,
      execute: async (...args) => {
        const out = await tool.execute(...args);
        results.push({ name: tool.name, details: out.details });
        return out;
      },
    }));
    const result = await runner({
      chatId: 'local_filing_comparison',
      message: filingPrompt,
      scopes: allowedScopes,
      tools,
      signal: engine.signal,
      responseLanguage: 'zh',
    });
    if (
      sessions.length !== 1 ||
      sessions[0].length !== 10 ||
      calls.length !== 2 ||
      result.usage.modelCalls !== 2 ||
      result.usage.toolCalls !== 1 ||
      calls.some((c) => c.status !== 200 || c.tools.length !== 10) ||
      reads.length !== 2 ||
      results.length !== 1 ||
      results[0].name !== 'research_market' ||
      result.usage.executedToolCalls !== 1 ||
      !result.answer.trim()
    )
      throw Object.assign(Error('The requested synthetic comparison could not be established.'), {
        code: 'VALIDATION_MISMATCH',
        usage: result.usage,
      });
    const report = checkFilingTask(results[0].details);
    return {
      model: validationModel,
      provider: validationProvider,
      chatTransport: 'loopback',
      modelCalls: calls,
      authorized: allowedScopes,
      usage: result.usage,
      source: 'synthetic',
      reads,
      checks: 'Deterministic task output checked. Inspect model wording separately.',
      answer: result.answer,
      companies: report.companies.map((c) => ({
        symbol: c.symbol,
        ratios: c.ratios,
        risks: c.findings,
      })),
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [engine, engineSHA256, weights] = process.argv.slice(2);
  if (!engine || !engineSHA256 || !weights)
    throw Error(
      'Expected an absolute llama-server path, its SHA-256 and an absolute path to the verified Qwen3-4B-Q4_K_M weights',
    );
  try {
    const result = await withLocalModel({ engine, engineSHA256, weights }, runLocalComparison);
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(JSON.stringify(validationFailure(error)));
    process.exitCode = 1;
  }
}
