import { longOptionBook, emptyLongTotals } from './long-options.ts';
import type { LedgerOpeningCoverage, OpeningCoverageStatus } from './ledger-opening-coverage.ts';
import { inspectOpeningCoverage, validOpeningCoverage } from './ledger-opening-coverage.ts';
import type {
  LedgerState,
  LedgerPosition,
  LedgerTrade,
  LedgerAssignment,
  LedgerDeliverySource,
  LedgerOptionCloseEvidence,
  LedgerOptionOpenEvidence,
} from './options-ledger-types.ts';
export class LedgerError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
export function fail(message: string): never {
  throw new LedgerError(message);
}
export const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
export const text = (value: unknown, limit = 500): string =>
  typeof value === 'string' && value.length <= limit ? value.trim() : fail('文本缺失或过长');
export function symbolOf(value: unknown): string {
  const symbol = text(value, 24).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9.\-^/]{0,23}$/.test(symbol))
    fail('标的代码只能包含字母、数字、点、横线、斜线或 ^');
  return symbol;
}
export function number(value: unknown, label: string): number {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '')
    fail(`${label}不能为空`);
  if (typeof value === 'string' && !/^-?\d+(?:\.\d+)?$/.test(value.trim()))
    fail(label + '必须是十进制数');
  const n = Number(value);
  if (!Number.isFinite(n) || Math.abs(n) > 1e12) fail(`${label}超出有效范围`);
  return n;
}
export function cents(value: unknown, label: string, signed = false): number {
  if (typeof value !== 'number' && typeof value !== 'string') fail(`${label}不能为空`);
  const raw = String(value).trim();
  if (!raw) fail(`${label}不能为空`);
  if (raw.length > 32) fail(`${label}超出有效范围`);
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(raw)) fail(`${label}最多保留两位小数，按整笔美元金额填写`);
  const [whole = '', fraction = ''] = raw.replace(/^-/, '').split('.');
  const absolute = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  const result = raw.startsWith('-') ? -absolute : absolute;
  if (!signed && result < 0n) fail(`${label}不能为负数`);
  if (absolute > 100000000000000n) fail(`${label}超出有效范围`);
  return Number(result);
}

/** Imported v2 amounts are integer cents, not dollars; do not use a float division. */
export function importedCents(value: unknown, label: string): string {
  if (typeof value !== 'number' && typeof value !== 'string') fail(`${label}缺少整数分`);
  const raw = String(value).trim();
  if (raw.length > 32 || !/^-?\d+$/.test(raw)) fail(`${label}必须是整数分`);
  const exact = BigInt(raw);
  const absolute = exact < 0n ? -exact : exact;
  if (absolute > 100000000000000n) fail(`${label}超出有效范围`);
  return `${exact < 0n ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}

/** Preserve the old numeric DTO only when it can round-trip every integer cent. */
function dollars(exactCents: bigint): number {
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  if (exactCents > max || exactCents < -max)
    fail('账本累计金额超出精确整数分范围，请核对原始记录；未四舍五入或写入');
  const value = Number(exactCents) / 100;
  if (displayedCents(value) !== exactCents)
    fail('账本金额无法无损表示到分，请核对原始记录；未四舍五入或写入');
  return value;
}
function displayedCents(value: number): bigint | null {
  const raw = String(value);
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(raw)) return null;
  const [whole = '', fraction = ''] = raw.replace(/^-/, '').split('.');
  const absolute = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  return raw.startsWith('-') ? -absolute : absolute;
}
function dateOf(value: unknown): string {
  const d = text(value, 10);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(d) ||
    !Number.isFinite(Date.parse(d)) ||
    new Date(d).toISOString().slice(0, 10) !== d
  )
    fail('日期无效');
  return d;
}
export function positionOf(p: unknown): LedgerPosition {
  if (!object(p)) fail('持仓格式错误');
  const shares = number(p.shares, '股数');
  if (
    shares < 0 ||
    !/^\d+(?:\.\d{1,6})?$/.test(String(p.shares).trim()) ||
    !Number.isSafeInteger(Math.round(shares * 1000000))
  )
    fail('股数必须非负且最多六位小数');
  const nominalCostCents = cents(p.nominalCost, '名义总成本');
  if (shares === 0 && nominalCostCents !== 0) fail('无持仓时名义总成本应为 0');
  const asOf = dateOf(p.asOf);
  if (p.openingCoverage !== undefined && !validOpeningCoverage(p.openingCoverage, asOf))
    fail('期初覆盖范围需要有效截止日期、全部期权现金流范围和来源；截止不能晚于持仓日期');
  return {
    ...(p.openingCoverage !== undefined ? { openingCoverage: p.openingCoverage } : {}),
    symbol: symbolOf(p.symbol),
    shares,
    nominalCostCents,
    openingNetCents: cents(p.openingNetPremium, '期初累计净权利金（无历史净额请明确填写0）', true),
    asOf,
    note: text(p.note ?? ''),
  };
}
export function tradeOf(t: unknown, makeId: () => string): LedgerTrade {
  if (!object(t)) fail('交易格式错误');
  if (t.strategy !== 'CSP' && t.strategy !== 'CC') fail('策略应为 CSP 或 CC');
  if (
    t.status !== 'open' &&
    t.status !== 'closed' &&
    t.status !== 'expired' &&
    t.status !== 'assigned'
  )
    fail('请选择期权状态');
  const contracts = number(t.contracts, '合约数');
  if (!Number.isInteger(contracts) || contracts < 1) fail('合约数必须为正整数');
  const grossCents = cents(t.openPremium, '卖出权利金');
  const buybackCents = cents(t.buybackCost, '买回支出（无支出请明确填写0）');
  const feesCents = cents(t.fees, '期权手续费（无费用请明确填写0）');
  if (t.status === 'open' && buybackCents > 0)
    fail('存在买回支出时请选择已平仓状态；部分平仓请拆分为两笔');
  const id = t.id ? text(t.id, 120) : makeId();
  if (!/^[\w-]+$/.test(id)) fail('交易编号无效');
  return {
    id,
    symbol: symbolOf(t.symbol),
    strategy: t.strategy,
    status: t.status,
    contracts,
    grossCents,
    buybackCents,
    feesCents,
    date: dateOf(t.date),
    note: text(t.note ?? ''),
    ...(t.assignment ? { assignment: assignmentRecord(t.assignment) } : {}),
    ...(t.openEvidence !== undefined ? { openEvidence: openEvidenceRecord(t.openEvidence) } : {}),
    ...(t.closeEvidence !== undefined
      ? { closeEvidence: closeEvidenceRecord(t.closeEvidence, t.status, contracts) }
      : {}),
  };
}
function openEvidenceRecord(value: unknown): LedgerOptionOpenEvidence {
  if (!object(value)) fail('实际开仓来源无效。');
  const integer = (key: string): number => {
    const n = value[key];
    if (
      typeof n !== 'number' ||
      !Number.isSafeInteger(n) ||
      n < 0 ||
      n > (key === 'contracts' ? Number.MAX_SAFE_INTEGER : 100000000000000)
    )
      fail('实际开仓来源数量或金额无效。');
    return n;
  };
  const contracts = integer('contracts');
  if (
    !contracts ||
    typeof value.contractRef !== 'string' ||
    !value.contractRef.trim() ||
    value.contractRef.length > 300 ||
    (value.relatedTradeId !== null &&
      (typeof value.relatedTradeId !== 'string' || !/^[\w-]{1,120}$/.test(value.relatedTradeId)))
  )
    fail('实际开仓来源合约或关联无效。');
  return {
    source: deliveryEvidence(value.source),
    asOf: dateOf(value.asOf),
    contracts,
    grossCents: integer('grossCents'),
    feesCents: integer('feesCents'),
    contractRef: value.contractRef,
    relatedTradeId: value.relatedTradeId,
  };
}
function closeEvidenceRecord(
  value: unknown,
  status: unknown,
  contracts: number,
): LedgerOptionCloseEvidence {
  if (!object(value) || status !== 'closed') fail('实际买回来源须对应已平仓记录。');
  const sourceTradeId = text(value.sourceTradeId, 120);
  if (!/^[\w-]+$/.test(sourceTradeId) || value.contracts !== contracts)
    fail('实际买回来源交易或数量不符。');
  const amount = (key: string): number => {
    const n = value[key];
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0 || n > 100000000000000)
      fail('实际买回来源金额须为非负整数分。');
    return n;
  };
  return {
    source: deliveryEvidence(value.source),
    sourceTradeId,
    asOf: dateOf(value.asOf),
    contracts,
    openingGrossCents: amount('openingGrossCents'),
    openingFeesCents: amount('openingFeesCents'),
    buybackCents: amount('buybackCents'),
    closingFeesCents: amount('closingFeesCents'),
  };
}
function assignmentRecord(value: unknown): LedgerAssignment {
  if (!object(value)) fail('行权记录无效');
  const amount = (key: string): number => {
    const n = number(value[key], key);
    if (n < 0 || (key.endsWith('Cents') && !Number.isSafeInteger(n))) fail('行权记录金额无效');
    return n;
  };
  return {
    ...(value.deliveryEvidence === undefined
      ? {}
      : { deliveryEvidence: deliveryEvidence(value.deliveryEvidence) }),
    date: dateOf(value.date),
    shares: amount('shares'),
    multiplier: amount('multiplier'),
    strikeCents: amount('strikeCents'),
    stockFeesCents: amount('stockFeesCents'),
    removedCostCents: amount('removedCostCents'),
    lossTransferredCents: amount('lossTransferredCents'),
    beforeShares: amount('beforeShares'),
    beforeNominalCents: amount('beforeNominalCents'),
    afterShares: amount('afterShares'),
    afterNominalCents: amount('afterNominalCents'),
  };
}
function deliveryEvidence(value: unknown): LedgerDeliverySource {
  if (!object(value) || value.kind !== 'HUMAN_RECONCILED') fail('交割来源记录无效');
  const accountId = text(value.accountId, 40);
  const eventId = text(value.eventId, 160);
  const sourceRef = text(value.sourceRef, 500);
  if (!/^[A-Za-z0-9-]{1,40}$/.test(accountId) || !eventId || !sourceRef)
    fail('交割来源身份或出处缺失');
  return { kind: 'HUMAN_RECONCILED', accountId, eventId, sourceRef };
}
function shareUnits(value: number): bigint {
  const raw = String(value);
  if (!/^\d+(?:\.\d{1,6})?$/.test(raw) || value > 1e12) fail('股数超出六位小数精度或有效范围');
  const [whole = '', fraction = ''] = raw.split('.');
  return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, '0'));
}
function sharesFromUnits(value: bigint): number {
  if (value < 0n || value > 1000000000000000000n) fail('交割后股数超出有效范围');
  const result = Number(value) / 1000000;
  if (shareUnits(result) !== value) fail('交割后股数无法无损保留到六位小数');
  return result;
}

/** Preview an actual full-trade assignment; stock loss transfers only to shares still held. */
export function previewAssignment(state: LedgerState, input: unknown): AssignmentPreview {
  if (!object(input)) fail('行权参数缺失');
  const trade = state.trades.find((t) => t.id === input.tradeId);
  if (!trade || trade.status !== 'open' || trade.assignment)
    fail('只能处理尚未行权的未平仓交易；部分合约行权请先拆分交易');
  if (
    (input.symbol !== undefined && symbolOf(input.symbol) !== trade.symbol) ||
    (input.strategy !== undefined && input.strategy !== trade.strategy)
  )
    fail('行权明细与交易标的或策略不一致');
  const strikeCents = cents(input.strike, '行权执行价');
  const stockFeesCents = cents(input.stockFees, '股票交割手续费（无费用请明确填写0）');
  const multiplier = number(input.multiplier, '每张合约股数');
  if (!Number.isInteger(multiplier) || multiplier < 1 || multiplier > 1000000)
    fail('合约乘数必须为正整数');
  const exactShares = BigInt(trade.contracts) * BigInt(multiplier);
  const shares = sharesFromUnits(exactShares * 1000000n);
  const proceeds = Number(exactShares * BigInt(strikeCents));
  if (!Number.isSafeInteger(proceeds) || !Number.isSafeInteger(shares)) fail('行权金额或数量过大');
  const before = state.positions[trade.symbol];
  if (trade.strategy === 'CC' && (!before || before.shares < shares))
    fail('已核对的持仓不足以交割');
  const beforeShares = before?.shares ?? 0;
  const beforeUnits = shareUnits(beforeShares);
  const beforeNominalCents = before?.nominalCostCents ?? 0;
  let removedCostCents = 0;
  let lossTransferredCents = 0;
  let afterShares;
  let afterNominalCents;
  if (trade.strategy === 'CSP') {
    afterShares = sharesFromUnits(beforeUnits + exactShares * 1000000n);
    afterNominalCents = beforeNominalCents + proceeds + stockFeesCents;
  } else {
    removedCostCents = cents(input.assignedNominalCost, '交割股票原名义总成本');
    if (removedCostCents > beforeNominalCents) fail('交割股票原成本不能超过总持仓成本');
    afterShares = sharesFromUnits(beforeUnits - exactShares * 1000000n);
    if (afterShares === 0 && removedCostCents !== beforeNominalCents)
      fail('全部出清时交割股票原成本应等于持仓总成本');
    lossTransferredCents = afterShares > 0 ? Math.max(0, removedCostCents - proceeds) : 0;
    afterNominalCents =
      afterShares > 0
        ? beforeNominalCents - removedCostCents + lossTransferredCents + stockFeesCents
        : 0;
  }
  if (strikeCents <= 0) fail('行权执行价必须大于零');
  if (!Number.isSafeInteger(afterNominalCents)) fail('行权后成本过大');
  const record = assignmentRecord({
    date: input.asOf,
    shares,
    multiplier,
    strikeCents,
    stockFeesCents,
    removedCostCents,
    lossTransferredCents,
    beforeShares,
    beforeNominalCents,
    afterShares,
    afterNominalCents,
  });
  if (record.date < trade.date) fail('交割日期不能早于原交易日期');
  const net = summarize(state).rows.find((r) => r.symbol === trade.symbol)?.netPremium ?? 0;
  return {
    tradeId: trade.id,
    symbol: trade.symbol,
    strategy: trade.strategy,
    record,
    position: {
      symbol: trade.symbol,
      shares: afterShares,
      nominalCostCents: afterNominalCents,
      openingNetCents: before?.openingNetCents ?? 0,
      ...(before?.openingCoverage ? { openingCoverage: before.openingCoverage } : {}),
      asOf: record.date,
      note: before?.note ?? '',
    },
    netPremium: net,
    actualPerShare: afterShares > 0 ? (afterNominalCents / 100 - net) / afterShares : null,
  };
}
export const emptyLedger = (): LedgerState => ({
  version: 2,
  revision: 0,
  positions: {},
  trades: [],
  proposals: [],
});

export function assertOpeningCoverage(position: LedgerPosition, trades: LedgerTrade[]): void {
  if (position.openingCoverage && !validOpeningCoverage(position.openingCoverage, position.asOf))
    fail('期初覆盖截止不能晚于持仓日期');
  const audit = inspectOpeningCoverage(position.symbol, position.openingCoverage, trades);
  if (audit.status === 'RECORDED_OVERLAP')
    fail(
      `标的 ${position.symbol} 的交易 ${audit.overlappingTradeIds.slice(0, 10).join(', ')} 与期初覆盖范围重叠；未写入，请人工核对独立现金流与截止范围`,
    );
}

/** Derive views from confirmed cash flows. No cross-symbol cost attribution. */
export function summarize(state: LedgerState): LedgerSummary {
  const long = longOptionBook(state, fail).totals;
  const symbols = [
    ...new Set([...Object.keys(state.positions), ...state.trades.map((t) => t.symbol)]),
  ].sort();
  const rows = symbols.map((symbol) => {
    const p = state.positions[symbol];
    const trades = state.trades.filter((t) => t.symbol === symbol);
    const gross = trades.reduce((s, t) => s + BigInt(t.grossCents), 0n);
    const buyback = trades.reduce((s, t) => s + BigInt(t.buybackCents), 0n);
    const fees = trades.reduce((s, t) => s + BigInt(t.feesCents), 0n);
    const calls = long.get(symbol) ?? emptyLongTotals();
    const net = BigInt(p?.openingNetCents ?? 0) + gross - buyback - fees + calls.net;
    const shares = p?.shares ?? null;
    const actual =
      p && shares !== null && shares > 0 ? dollars(BigInt(p.nominalCostCents) - net) : null;
    return {
      symbol,
      shares,
      nominalTotal: p ? dollars(BigInt(p.nominalCostCents)) : null,
      nominalPerShare:
        p && shares !== null && shares > 0 ? dollars(BigInt(p.nominalCostCents)) / shares : null,
      grossPremium: dollars(gross),
      buyback: dollars(buyback),
      fees: dollars(fees + calls.fees),
      ...(calls.lastDate
        ? {
            longOptions: {
              buys: dollars(calls.bought),
              sales: dollars(calls.sold),
              fees: dollars(calls.fees),
              net: dollars(calls.net),
              contracts: calls.contracts,
              asOf: calls.lastDate,
            },
          }
        : {}),
      openingNetPremium: dollars(BigInt(p?.openingNetCents ?? 0)),
      openingCoverage: p?.openingCoverage ?? null,
      openingCoverageAudit: inspectOpeningCoverage(symbol, p?.openingCoverage, trades),
      netPremium: dollars(net),
      actualTotal: actual,
      actualPerShare: shares !== null && shares > 0 && actual !== null ? actual / shares : null,
      openContracts: trades.filter((t) => t.status === 'open').reduce((s, t) => s + t.contracts, 0),
      asOf: p?.asOf ?? null,
      note: p?.note ?? '',
      positionKnown: !!p,
    };
  });
  const held = rows.filter((r) => r.shares !== null && r.shares > 0);
  const sum = (
    rs: typeof rows,
    key: 'nominalTotal' | 'actualTotal' | 'netPremium' | 'grossPremium',
  ): number =>
    dollars(
      rs.reduce((s, r) => {
        const amount = displayedCents(r[key] ?? 0);
        if (amount === null) fail('账本汇总金额无法无损表示到分');
        return s + amount;
      }, 0n),
    );
  return {
    rows,
    totals: {
      holdingSymbols: held.length,
      nominalTotal: sum(held, 'nominalTotal'),
      actualTotal: sum(held, 'actualTotal'),
      netPremium: sum(rows, 'netPremium'),
      grossPremium: sum(rows, 'grossPremium'),
      missingPositions: rows.filter((r) => !r.positionKnown).length,
    },
  };
}

/** Exact calculation result; unknown values retain their nullable representation. */
export type AssignmentPreview = {
  tradeId: string;
  symbol: string;
  strategy: 'CC' | 'CSP';
  record: LedgerAssignment;
  position: {
    asOf: string;
    note: string;
    openingCoverage?: LedgerOpeningCoverage | undefined;
    symbol: string;
    shares: number;
    nominalCostCents: number;
    openingNetCents: number;
  };
  netPremium: number;
  actualPerShare: number | null;
};

/** Exact calculation result; unknown values retain their nullable representation. */
export type LedgerSummary = {
  rows: {
    symbol: string;
    shares: number | null;
    nominalTotal: number | null;
    nominalPerShare: number | null;
    grossPremium: number;
    buyback: number;
    fees: number;
    longOptions?: {
      buys: number;
      sales: number;
      fees: number;
      net: number;
      contracts: number;
      asOf: string;
    };
    openingNetPremium: number;
    openingCoverage: LedgerOpeningCoverage | null;
    openingCoverageAudit: { status: OpeningCoverageStatus; overlappingTradeIds: string[] };
    netPremium: number;
    actualTotal: number | null;
    actualPerShare: number | null;
    openContracts: number;
    asOf: string | null;
    note: string;
    positionKnown: boolean;
  }[];
  totals: {
    holdingSymbols: number;
    nominalTotal: number;
    actualTotal: number;
    netPremium: number;
    grossPremium: number;
    missingPositions: number;
  };
};
