import {
  OptionCandidateRowSchema,
  OptionCandidateRulesSchema,
  OptionCandidateScreenSchema,
} from '../../contracts/src/option-candidate-screen.ts';
import type {
  OptionCandidateRules,
  OptionCandidateRow,
  OptionCandidateRanked,
  OptionCandidateExclusion,
  OptionTermCoverage,
  OptionCandidateScreen,
} from '../../contracts/src/option-candidate-screen.ts';
import { OptionResearchQuerySchema } from '../../contracts/src/option-metrics.ts';
import type { OptionResearchQuery } from '../../contracts/src/option-metrics.ts';
import type { TaskProviderResult, TaskContext } from '../../domain/src/trading-task-ports.ts';
import {
  assessCandidateLiquidity,
  compareCandidateLiquidity,
  sameCandidateDecimal,
} from '../../domain/src/option-candidate-screen.ts';
import { consistentReportedEquity } from '../../contracts/src/option-reporting.ts';
import { TradingError } from '../../domain/src/trading-error.ts';

function check(context: TaskContext): void {
  context.signal?.throwIfAborted();
  context.assertCurrent?.();
}
function liquidity(row: OptionCandidateRow): {
  contract: string;
  bid: string | null;
  ask: string | null;
  openInterest: string | null;
} {
  return {
    contract: row.contract,
    bid: row.bid,
    ask: row.ask,
    openInterest: row.supplierMetrics.openInterest.value,
  };
}
function identity(row: OptionCandidateRow, query: OptionResearchQuery): boolean {
  const occ = row.contract.match(/^([A-Z0-9.]+)(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/);
  if (!occ || occ[1] !== query.symbol || row.underlying !== query.symbol) return false;
  const strike = BigInt(occ[6]!);
  return (
    row.expiration === `20${occ[2]}-${occ[3]}-${occ[4]}` &&
    row.right === (occ[5] === 'C' ? 'CALL' : 'PUT') &&
    sameCandidateDecimal(
      row.strike,
      `${strike / 1000n}.${(strike % 1000n).toString().padStart(3, '0')}`,
    )
  );
}
/** Bounded source pages only, with no broker account, draft or execution capability. */
export async function screenOptionCandidates(
  input: OptionResearchQuery,
  criteria: OptionCandidateRules,
  context: TaskContext,
  ports: {
    read(query: OptionResearchQuery, context: TaskContext): Promise<TaskProviderResult>;
    now(): number;
  },
): Promise<{ firstPage: TaskProviderResult; screening: OptionCandidateScreen }> {
  const query = OptionResearchQuerySchema.parse(input);
  const rules = OptionCandidateRulesSchema.parse(criteria);
  if (!context.allowedScopes.includes('market') || !context.allowedScopes.includes('compute'))
    throw new TradingError('SCOPE_DENIED', '筛选需要本轮市场数据与确定性计算权限。', 403);
  const deadline = AbortSignal.timeout(30000);
  const readContext = {
    ...context,
    signal: context.signal ? AbortSignal.any([context.signal, deadline]) : deadline,
  };
  check(context);
  if (rules.openInterestOnOrAfter > new Date(ports.now()).toISOString().slice(0, 10))
    throw new TradingError('OPTION_SCREEN_DATE', 'OI 最早日期不能晚于当前 UTC 日期。', 400);
  let firstPage: TaskProviderResult | null = null;
  let cursor = query.cursor;
  const requestedCursors = new Set<string>();
  const rows = new Map<string, { row: OptionCandidateRow; sourcePage: number }>();
  const contractsById = new Map<string, string>();
  const conflicting = new Set<string>();
  const excluded: OptionCandidateExclusion[] = [];
  let duplicatesCollapsed = 0;
  let rowsRead = 0;
  const contractCoverage: OptionTermCoverage[] = [];
  let pagesRead = 0;
  let nextCursor: string | null = null;
  let stopReason: OptionCandidateScreen['stopReason'] = 'PAGE_LIMIT';
  for (let pageNumber = 0; pageNumber < rules.maxPages; pageNumber++) {
    check(context);
    if (deadline.aborted) {
      stopReason = 'TIME_LIMIT';
      break;
    }
    const cursorKey = cursor ?? '';
    if (requestedCursors.has(cursorKey)) {
      stopReason = 'REPEATED_CURSOR';
      break;
    }
    requestedCursors.add(cursorKey);
    let page: TaskProviderResult;
    try {
      page = await ports.read({ ...query, ...(cursor ? { cursor } : {}) }, readContext);
    } catch (error) {
      check(context);
      if (!firstPage) throw error;
      stopReason = deadline.aborted ? 'TIME_LIMIT' : 'PAGE_FAILED';
      break;
    }
    check(context);
    if (deadline.aborted) {
      stopReason = 'TIME_LIMIT';
      break;
    }
    if (
      !Array.isArray(page.data) ||
      page.data.length > query.limit ||
      (firstPage && (page.source !== firstPage.source || page.mode !== firstPage.mode))
    ) {
      if (!firstPage)
        throw new TradingError('OPTION_SCREEN_SOURCE', '期权来源页缺失或格式不匹配。', 502);
      stopReason = 'PAGE_FAILED';
      break;
    }
    firstPage ??= page;
    pagesRead++;
    rowsRead += page.data.length;
    const terms: OptionCandidateRow['supplierMetrics']['reporting'][] = [];
    for (const [index, raw] of page.data.entries()) {
      const parsed = OptionCandidateRowSchema.safeParse(raw);
      if (!parsed.success) {
        const label =
          raw !== null &&
          typeof raw === 'object' &&
          !Array.isArray(raw) &&
          typeof raw.contract === 'string' &&
          raw.contract.length > 0 &&
          raw.contract.length <= 80
            ? raw.contract
            : `page-${pagesRead}-row-${index + 1}`;
        conflicting.add(label);
        excluded.push({
          contract: label,
          disposition: 'REVIEW',
          reasons: ['ROW_SCHEMA_OR_SOURCE_MISSING'],
        });
        continue;
      }
      const row = parsed.data;
      terms.push(row.supplierMetrics.reporting);
      // Quote pages independently fetch the contract master. Its UUIDs must
      // still identify exactly one contract across the entire screen.
      const id = row.supplierMetrics.reporting?.terms?.id?.toLowerCase();
      if (id) {
        const contract = contractsById.get(id);
        if (contract && contract !== row.contract) {
          conflicting.add(contract);
          conflicting.add(row.contract);
        } else contractsById.set(id, row.contract);
      }
      const previous = rows.get(row.contract);
      if (previous) {
        if (JSON.stringify(previous.row) === JSON.stringify(row)) duplicatesCollapsed++;
        else conflicting.add(row.contract);
      } else rows.set(row.contract, { row, sourcePage: pagesRead });
    }
    const first = terms[0];
    const batch =
      first &&
      terms.length === page.data.length &&
      terms.every(
        (x) =>
          x &&
          x.status === first.status &&
          x.pages === first.pages &&
          x.sourceRows === first.sourceRows,
      );
    contractCoverage.push({
      page: pagesRead,
      rows: page.data.length,
      matched: batch ? terms.filter((r) => r?.matchPage).length : 0,
      pages: batch ? first.pages : 0,
      status: batch ? first.status : 'UNVERIFIED',
    });
    nextCursor = page.nextCursor ?? null;
    if (
      nextCursor !== null &&
      !OptionResearchQuerySchema.shape.cursor.safeParse(nextCursor).success
    ) {
      nextCursor = null;
      stopReason = 'PAGE_FAILED';
      break;
    }
    if (nextCursor === null) {
      stopReason = page.complete === true ? 'SOURCE_EXHAUSTED' : 'INCOMPLETE_WITHOUT_CURSOR';
      break;
    }
    if (page.complete === true) {
      stopReason = 'PAGE_FAILED';
      break;
    }
    if (requestedCursors.has(nextCursor)) {
      stopReason = 'REPEATED_CURSOR';
      break;
    }
    cursor = nextCursor;
  }
  if (!firstPage) throw new TradingError('OPTION_SCREEN_SOURCE', '未读取到期权来源页。', 502);
  const now = ports.now();
  const evaluatedAt = new Date(now).toISOString();
  const ranked: OptionCandidateRanked[] = [];
  const feeds = new Set([...rows.values()].map(({ row }) => row.supplierMetrics.feed));
  for (const { row, sourcePage } of rows.values()) {
    const reasons: string[] = [];
    const metric = row.supplierMetrics;
    const interest = metric.openInterest;
    const quoteTime = metric.quoteAsOf === null ? NaN : Date.parse(metric.quoteAsOf);
    const received = Date.parse(metric.receivedAt);
    const info = metric.reporting;
    if (
      info &&
      (info.contract !== row.contract ||
        info.underlying !== row.underlying ||
        info.strike !== row.strike ||
        info.side !== row.right ||
        info.expiry !== row.expiration ||
        info.feedRequested !== metric.feed ||
        (info.terms && info.terms.receivedAt !== interest.receivedAt))
    )
      reasons.push('CONTRACT_REPORT_MISMATCH');
    if (info && (info.status !== 'COMPLETE' || info.matchPage === null))
      reasons.push('CONTRACT_METADATA_NOT_VERIFIED');
    if (rules.requireReportedEquity && !consistentReportedEquity(info))
      reasons.push('REPORTED_EQUITY_NOT_VERIFIED');
    if (feeds.size > 1) reasons.push('FEED_CONFLICT');
    if (
      (firstPage.mode === 'live' && metric.feed !== 'opra') ||
      (firstPage.mode === 'delayed' && metric.feed !== 'indicative')
    )
      reasons.push('FEED_MODE_MISMATCH');
    if (conflicting.has(row.contract)) reasons.push('DUPLICATE_CONFLICT');
    if (!identity(row, query)) reasons.push('CONTRACT_IDENTITY_MISMATCH');
    if (row.expiration < query.from || row.expiration > query.to || row.right !== query.right)
      reasons.push('OUTSIDE_REQUESTED_CONTRACT_RANGE');
    if (
      !firstPage.source ||
      (firstPage.mode !== 'synthetic' &&
        (firstPage.source !== 'alpaca' ||
          (firstPage.mode !== 'live' && firstPage.mode !== 'delayed')))
    )
      reasons.push('SOURCE_NOT_VERIFIED');
    if (!Number.isFinite(quoteTime) || row.asOf === null || Date.parse(row.asOf) !== quoteTime)
      reasons.push('QUOTE_TIME_MISSING_OR_CONFLICT');
    else if (quoteTime > now || quoteTime > received || received > now)
      reasons.push('QUOTE_TIME_IN_FUTURE');
    else if (now - quoteTime > rules.maxQuoteAgeSeconds * 1000) reasons.push('QUOTE_TOO_OLD');
    if (interest.dataDate === null) reasons.push('OPEN_INTEREST_DATE_MISSING');
    else if (
      interest.dataDate < rules.openInterestOnOrAfter ||
      interest.dataDate > evaluatedAt.slice(0, 10)
    )
      reasons.push('OPEN_INTEREST_DATE_OUTSIDE_RANGE');
    if (
      interest.dataDate &&
      interest.receivedAt &&
      interest.dataDate > new Date(interest.receivedAt).toISOString().slice(0, 10)
    )
      reasons.push('OPEN_INTEREST_DATE_IN_FUTURE');
    if (interest.receivedAt !== null && Date.parse(interest.receivedAt) > now)
      reasons.push('OPEN_INTEREST_RECEIVED_IN_FUTURE');
    const assessment = assessCandidateLiquidity(liquidity(row), rules);
    reasons.push(...assessment.reasons);
    if (reasons.length)
      excluded.push({
        contract: row.contract,
        disposition: reasons.some((reason) =>
          /MISSING|CONFLICT|MISMATCH|UNSUPPORTED|FUTURE|NOT_VERIFIED/.test(reason),
        )
          ? 'REVIEW'
          : 'REJECTED',
        reasons,
      });
    else if (assessment.relativeSpread !== null)
      ranked.push({
        ...row,
        sourcePage,
        relativeSpread: assessment.relativeSpread,
        quoteAgeSeconds: (now - quoteTime) / 1000,
      });
  }
  ranked.sort((a, b) => compareCandidateLiquidity(liquidity(a), liquidity(b)));
  check(context);
  return {
    firstPage,
    screening: OptionCandidateScreenSchema.parse({
      schemaVersion: 1,
      symbol: query.symbol,
      from: query.from,
      to: query.to,
      right: query.right,
      evaluatedAt,
      source: firstPage.source,
      mode: firstPage.mode ?? null,
      rules,
      pagesRead,
      rowsRead,
      eligibleCount: ranked.length,
      duplicatesCollapsed,
      contractCoverage,
      sourceExhausted: stopReason === 'SOURCE_EXHAUSTED',
      startedFromCursor: query.cursor !== undefined,
      stopReason,
      nextCursor,
      ranked: ranked.slice(0, rules.maxResults),
      excluded,
      orderSubmitted: false,
    }),
  };
}
