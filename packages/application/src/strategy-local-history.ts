import type {
  localAccountRecordSchema,
  localFillRecordSchema,
  localOrderRecordSchema,
} from '../../contracts/src/local-paper.ts';
import { StrategyRecordSchema } from '../../contracts/src/strategy-records.ts';
import type { StrategyRecord } from '../../contracts/src/strategy-records.ts';
import {
  StrategyLocalInputSchema,
  StrategyLocalSaveSchema,
  StrategyLocalResultSchema,
} from '../../contracts/src/strategy-local-history.ts';
import type {
  StrategyLocalInput,
  StrategyLocalResult,
  StrategyLocalProof,
} from '../../contracts/src/strategy-local-history.ts';
import type { StrategyInstrument } from '../../contracts/src/strategy-settlement.ts';
import { assertTrading, TradingError } from '../../domain/src/trading-error.ts';
import { observedSeriesIssue } from '../../domain/src/strategy-records.ts';
import { settlementIssue } from '../../domain/src/strategy-settlement.ts';
import { sourceTime } from '../../domain/src/value-account.ts';
export interface LocalFeed {
  account: ReturnType<typeof localAccountRecordSchema.parse>;
  orders: ReturnType<typeof localOrderRecordSchema.parse>[];
  fills: ReturnType<typeof localFillRecordSchema.parse>[];
}
export interface LocalStrategyPort {
  version(id: string): {
    strategyId: string;
    version: number;
    requiredScopes: readonly string[];
    fields: Record<string, unknown>;
  } | null;
  feed(id: string): LocalFeed;
  owner(id: string): string | null;
  record(value: StrategyLocalResult, proof: StrategyLocalProof): boolean;
  transaction<T>(work: () => T): T;
  hash(input: unknown): string;
  now(): number;
}
interface Context {
  authority: string;
  signal?: AbortSignal;
}
function requireMatch(ok: unknown): asserts ok {
  assertTrading(
    ok,
    'LOCAL_HISTORY_MISMATCH',
    '本地模拟账户、成交、费用、合约或收盘估值不能完整核对。请核对专用账户和估值日期。',
    409,
  );
}
function minor(value: string): bigint {
  return BigInt(value.replace('.', ''));
}
function safe(value: bigint): number {
  const n = Number(value);
  requireMatch(Number.isSafeInteger(n));
  return n;
}
function localRecord(input: StrategyLocalInput, feed: LocalFeed, sourceId: string): StrategyRecord {
  const { account, orders, fills } = feed;
  const { points: marks, sourceRef, asOf } = input.valuations;
  const first = marks[0]?.date;
  const last = marks.at(-1)?.date;
  requireMatch(first && last && first < last && asOf.slice(0, 10) > last && fills.length > 0);
  const orderIndex = new Map(orders.map((order) => [order.id, order]));
  requireMatch(orderIndex.size === orders.length);
  const totals = new Map<string, { qty: bigint; fees: bigint }>();
  const assets = new Map<string, StrategyInstrument>();
  const qty = new Map<string, bigint>();
  const points: StrategyRecord['points'] = [];
  const trades: StrategyRecord['trades'] = [];
  const executions: { executionId: string; priceCents: number }[] = [];
  let cursor = 0;
  let cash = minor(account.initialCash);
  const events = [...fills].sort(
    (a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || a.id.localeCompare(b.id),
  );
  for (const point of marks) {
    requireMatch(!points.length || point.date > (points.at(-1)?.date ?? ''));
    while (cursor < events.length) {
      const event = events[cursor];
      if (!event || event.occurredAt.slice(0, 10) > point.date) break;
      cursor++;
      const row = orderIndex.get(event.orderId);
      const accepted = sourceTime(row?.acceptedAt);
      const occurred = sourceTime(event.occurredAt);
      requireMatch(
        event.revision === 1 &&
          event.accountId === account.id &&
          event.occurredAt.slice(0, 10) > first &&
          accepted !== null &&
          occurred !== null &&
          accepted <= occurred &&
          row &&
          row.order.accountId === account.id &&
          row.order.symbol === event.symbol,
      );
      const { symbol, side, assetClass, contract } = row.order;
      const price = minor(event.price);
      const limit = minor(row.order.limitPrice);
      requireMatch(price > 0n && (side === 'BUY' ? price <= limit : price >= limit));
      const quantity = (side === 'BUY' ? 1n : -1n) * BigInt(event.quantity);
      const fee = minor(event.fee);
      const instrument: StrategyInstrument =
        assetClass === 'STOCK' ? { symbol, assetClass } : { symbol, assetClass, ...contract };
      requireMatch(
        !assets.has(symbol) || JSON.stringify(assets.get(symbol)) === JSON.stringify(instrument),
      );
      assets.set(symbol, instrument);
      cash -= quantity * price * BigInt(contract?.multiplier ?? 1) + fee;
      qty.set(symbol, (qty.get(symbol) ?? 0n) + quantity);
      trades.push({
        executionId: event.id,
        date: event.occurredAt.slice(0, 10),
        symbol,
        quantity: safe(quantity),
        feeCents: safe(fee),
        reason: 'LOCAL_PAPER · ' + event.orderId,
      });
      executions.push({ executionId: event.id, priceCents: safe(price) });
      const total = totals.get(event.orderId) ?? { qty: 0n, fees: 0n };
      totals.set(event.orderId, {
        qty: total.qty + BigInt(event.quantity),
        fees: total.fees + fee,
      });
    }
    const prices = new Map(point.marks.map((row) => [row.symbol, row.priceCents]));
    requireMatch(prices.size === point.marks.length && cash >= 0n);
    let value = cash;
    const positions: StrategyRecord['points'][number]['positions'] = [];
    for (const [symbol, quantity] of qty) {
      if (quantity === 0n) continue;
      const asset = assets.get(symbol);
      const price = prices.get(symbol);
      requireMatch(asset && price !== undefined);
      const total =
        quantity * BigInt(price) * BigInt(asset.assetClass === 'OPTION' ? asset.multiplier : 1);
      value += total;
      positions.push({ symbol, quantity: safe(quantity), marketValueCents: safe(total) });
    }
    requireMatch(positions.length === prices.size && value >= 0n);
    points.push({ date: point.date, valueCents: safe(value), cashCents: safe(cash), positions });
  }
  requireMatch(cursor === events.length && cash === BigInt(account.cashCents));
  for (const row of orders) {
    const total = totals.get(row.id) ?? { qty: 0n, fees: 0n };
    requireMatch(
      row.order.accountId === account.id &&
        total.qty === BigInt(row.filledQuantity ?? 0) &&
        total.fees === BigInt(row.paidFeesCents ?? 0),
    );
    if (total.qty > 0n)
      requireMatch(
        total.qty <= BigInt(row.order.quantity) &&
          row.remainingQuantity === row.order.quantity - Number(total.qty) &&
          (total.qty === BigInt(row.order.quantity)
            ? row.status === 'FILLED'
            : ['PARTIALLY_FILLED', 'CANCELLED', 'EXPIRED'].includes(row.status)),
      );
  }
  for (const [symbol, n] of qty) {
    const p = account.positions[symbol];
    const asset = assets.get(symbol);
    requireMatch(p && asset && BigInt(p.quantity) === n && p.assetClass === asset.assetClass);
    if (asset.assetClass === 'OPTION')
      requireMatch(
        p.contract &&
          p.contract.underlying === asset.underlying &&
          p.contract.expiration === asset.expiration &&
          p.contract.multiplier === asset.multiplier &&
          p.contract.right === asset.right &&
          p.contract.strike === asset.strike,
      );
  }
  requireMatch(
    Object.values(account.positions).every((p) => qty.get(p.symbol) === BigInt(p.quantity)),
  );
  const record = StrategyRecordSchema.parse({
    schemaVersion: 1,
    kind: 'SIMULATION',
    versionId: input.versionId,
    sourceId,
    sourceLabel: 'LOCAL_PAPER',
    accountLabel: account.id,
    asOf,
    currency: account.currency,
    cashFlows: 'NONE_CONFIRMED',
    points,
    trades,
    settlement: {
      complete: true,
      sourceRef,
      accountLabel: account.id,
      versionId: input.versionId,
      instruments: [...assets.values()],
      executions,
      otherCash: [],
    },
  });
  const issue = observedSeriesIssue(record) ?? settlementIssue(record);
  if (issue) throw new TradingError('INVALID_STRATEGY_RECORD', issue, 400);
  return record;
}
export class LocalStrategyHistory {
  private readonly port: LocalStrategyPort;
  constructor(port: LocalStrategyPort) {
    this.port = port;
  }
  private build(
    input: StrategyLocalInput,
    context: Context,
    expected?: string,
  ): StrategyLocalResult {
    context.signal?.throwIfAborted();
    const scopes = new Set<string>(input.allowedScopes);
    assertTrading(
      context.authority === 'HUMAN_UI' &&
        scopes.has('portfolio') &&
        scopes.has('compute') &&
        (!expected || scopes.has('researchWrite')),
      'SCOPE_DENIED',
      '需要本人、私人研究和计算权限，保存还需研究写入权限。',
      403,
    );
    return this.port.transaction(() => {
      const version = this.port.version(input.versionId);
      assertTrading(
        version && version.requiredScopes.every((scope) => scopes.has(scope)),
        'STRATEGY_RESEARCH_NOT_FOUND',
        '策略版本不存在或尚未授权读取。',
        404,
      );
      const owner = this.port.owner(input.accountId);
      assertTrading(
        owner === null || owner === input.versionId,
        'LOCAL_HISTORY_ASSIGNED',
        '本地模拟账户已归属另一固定版本，不能重复归属。',
        409,
      );
      const feed = this.port.feed(input.accountId);
      requireMatch(
        feed.account.revision === input.revision &&
          feed.account.id === input.accountId &&
          Date.parse(input.valuations.asOf) <= this.port.now(),
      );
      const sourceId =
        'local-paper-' +
        this.port.hash([
          input.versionId,
          input.accountId,
          input.revision,
          input.valuations.sourceRef,
        ]);
      const record = localRecord(input, feed, sourceId);
      const proof: StrategyLocalProof = {
        authority: 'LOCAL_PAPER_FILLS',
        accountId: input.accountId,
        revision: input.revision,
        confirmedDedicatedAccount: true,
        inputHash: this.port.hash(input.valuations),
        feedHash: this.port.hash(feed),
      };
      const runId = 'local-' + this.port.hash({ versionId: input.versionId, sourceId });
      const digest = this.port.hash({ record, proof, runId });
      assertTrading(
        !expected || digest === expected,
        'LOCAL_HISTORY_CHANGED',
        '预览或账户已改变，请重新预览。',
        409,
      );
      const value = StrategyLocalResultSchema.parse({
        authority: proof.authority,
        accountId: input.accountId,
        revision: input.revision,
        digest,
        runId,
        record,
        strategyId: version.strategyId,
        version: version.version,
        name: typeof version.fields.name === 'string' ? version.fields.name : version.strategyId,
        saved: !!expected,
        deduplicated: false,
      });
      context.signal?.throwIfAborted();
      if (expected) value.deduplicated = this.port.record(value, proof);
      context.signal?.throwIfAborted();
      return value;
    });
  }
  preview(raw: unknown, context: Context): StrategyLocalResult {
    return this.build(StrategyLocalInputSchema.parse(raw), context);
  }
  save(raw: unknown, context: Context): StrategyLocalResult {
    const {
      digest,
      confirmedDedicatedAccount: _reviewed,
      ...input
    } = StrategyLocalSaveSchema.parse(raw);
    return this.build(input, context, digest);
  }
}
