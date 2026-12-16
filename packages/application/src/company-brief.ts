import { DisclosureLookupSchema } from '../../contracts/src/public-events.ts';
import { matchesCompanyFiling } from '../../contracts/src/company-brief.ts';
import { SecPacketSchema } from '../../contracts/src/filings.ts';
import type { TradingTaskInput } from '../../contracts/src/trading-tasks.ts';
import type { TradingTaskDependencies, TaskDocument } from '../../domain/src/trading-task-ports.ts';
import { researchFilings } from './filing-research.ts';
import { researchPublicEvents } from './public-events.ts';
import {
  requireScope,
  missing,
  observe,
  safeDocument,
  TradingTaskError,
  type TaskState,
} from './tasks/common.ts';

// Lookup hints only. The SEC submissions index must still identify the exact symbol at read time.
const identities = new Map([
  ['AAPL', '0000320193'],
  ['MSFT', '0000789019'],
  ['NVDA', '0001045810'],
  ['TSLA', '0001318605'],
  ['AMZN', '0001018724'],
  ['META', '0001326801'],
  ['GOOG', '0001652044'],
  ['GOOGL', '0001652044'],
  ['AMD', '0000002488'],
  ['NFLX', '0001065280'],
  ['IBM', '0000051143'],
  ['JPM', '0000019617'],
  ['AVGO', '0001730168'],
  ['ORCL', '0001341439'],
  ['INTC', '0000050863'],
  ['COST', '0000909832'],
]);

export async function companyResearch(
  input: TradingTaskInput<'research_market'>,
  dependencies: Pick<TradingTaskDependencies, 'market' | 'now'>,
  state: TaskState,
): Promise<TaskDocument> {
  requireScope(state, 'market');
  const q = input.companyBrief;
  if (
    !q ||
    input.fileIds.length ||
    input.symbols.length ||
    input.inspectEventFiles ||
    Object.keys(input).some(
      (key) =>
        !['question', 'companyBrief', 'fileIds', 'symbols', 'inspectEventFiles'].includes(key),
    )
  )
    throw new TradingTaskError('COMPANY_BRIEF_ONLY', '公司资料查询请单独使用标的和查询类型。');
  const { view, symbol } = q;
  if (view !== 'DISCLOSURES') requireScope(state, 'compute');
  let cik = q.cik ?? identities.get(symbol);
  if (!cik && dependencies.market?.secIssuer) {
    try {
      const found = DisclosureLookupSchema.safeParse(
        await dependencies.market.secIssuer(symbol, state.context),
      );
      state.context.signal?.throwIfAborted();
      if (found.success && found.data.symbol === symbol) cik = found.data.cik;
    } catch {
      state.context.signal?.throwIfAborted();
      state.warnings.push('SEC 股票代码目录暂不可用。不能据此认定公司没有财报。');
    }
  }
  const base = {
    question: input.question,
    securities: [],
    opportunities: null,
    calendar: null,
    documents: [],
    calculation: null,
    savedReport: null,
  };
  if (!cik) {
    missing(state, symbol + '.cik', '请提供这家公司的十位 SEC CIK，或从已核验的申报材料中选择。');
    return base;
  }
  if (view === 'DISCLOSURES') {
    const date = new Date(dependencies.now());
    const to = date.toISOString().slice(0, 10);
    date.setUTCDate(date.getUTCDate() - 364);
    const from = date.toISOString().slice(0, 10);
    const report = await researchPublicEvents(
      {
        question: input.question,
        symbols: [],
        fileIds: [],
        inspectEventFiles: false,
        publicEvents: {
          categories: ['COMPANY'],
          company: { symbol, cik },
          filter: { dateField: 'ACCEPTANCE', from, to },
        },
      },
      dependencies,
      state,
    );
    state.warnings.push('最近 365 天的 SEC 8-K 与 8-K/A 索引。标题和事项编号不代表已读公告正文。');
    return { ...base, publicEvents: safeDocument(report) };
  }
  const query = { symbol, cik, view };
  const raw = await observe(state, symbol + '.latestFiling', async () => {
    if (!dependencies.market?.companyBrief)
      throw new TradingTaskError('UNCONFIGURED', '未启用公开财报。');
    return dependencies.market.companyBrief(query, state.context);
  });
  if (!raw) return base;
  if (!matchesCompanyFiling(query, raw.data))
    throw new TradingTaskError('SOURCE_QUERY_MISMATCH', '返回的公司或报告期与请求不符。', 502);
  const { from, to, period, currency } = SecPacketSchema.parse(raw.data).requested;
  const report = await researchFilings(
    { from, to, period, currency, companies: [{ symbol, cik }] },
    { now: dependencies.now, market: { ...dependencies.market!, filings: async () => raw } },
    state,
  );
  state.warnings.push(
    '取自 SEC 最近申报索引，按申报编号及实际报告期核对。缺失的单季现金流不会用年初至今的累计数代替。',
  );
  return { ...base, filingReport: safeDocument(report) };
}
