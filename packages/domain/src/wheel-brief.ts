import type { TaskAccountSnapshot, TaskLedgerSnapshot } from './trading-task-ports.ts';

import {
  SCALE,
  fixed,
  formatted,
  doc,
  rows,
  text,
  positiveInteger,
  expiry,
} from './wheel-brief-values.ts';

/** Snapshot-only information. Never a current allocation decision or order authorization. */
export function buildWheelBrief(
  snapshot: TaskAccountSnapshot,
  ledger: TaskLedgerSnapshot | null,
): WheelBriefReport {
  const positions = rows(snapshot.data.positions);
  const coverage = doc(snapshot.data.coverage);
  const positionSetKnown =
    coverage.positionsComplete === true && !snapshot.missing?.length && snapshot.asOf !== null;
  const malformedOptionQuantity = positions.some(
    (row) => ['OPT', 'OPTION'].includes(String(row.assetClass)) && fixed(row.quantity) === null,
  );
  const shortOptions = positions
    .filter(
      (row) =>
        ['OPT', 'OPTION'].includes(String(row.assetClass)) && (fixed(row.quantity) ?? 0n) < 0n,
    )
    .map((row) => {
      const quantity = fixed(row.quantity)!;
      const contracts = positiveInteger(formatted(-quantity));
      const multiplier = positiveInteger(row.multiplier);
      const strike = fixed(row.strike);
      const right = ['C', 'CALL'].includes(String(row.right))
        ? ('CALL' as const)
        : ['P', 'PUT'].includes(String(row.right))
          ? ('PUT' as const)
          : null;
      const standard =
        row.standardDeliverableVerified === true &&
        row.settlementType === 'PHYSICAL' &&
        multiplier !== null &&
        fixed(row.deliverableShares) === multiplier;
      const missing: string[] = [];
      if (!text(row.underlyingSymbol)) missing.push('期权标的未核验');
      if (
        !contracts ||
        !multiplier ||
        strike === null ||
        strike <= 0n ||
        !right ||
        !text(row.currency)
      )
        missing.push('张数、乘数、行权价、方向或币种未核验');
      if (!standard) missing.push('标准实物交割物未核验');
      if (!expiry(row.expiration)) missing.push('到期日期未知');
      return {
        instrumentId: String(row.instrumentId),
        symbol: text(row.symbol),
        underlyingSymbol: text(row.underlyingSymbol),
        currency: text(row.currency),
        right,
        contracts: formatted(contracts),
        multiplier: formatted(multiplier),
        strike: formatted(strike),
        expiration: expiry(row.expiration),
        standardDeliverableVerified: standard,
        missing,
      };
    });
  const bound = (ledger?.positions ?? []).filter(
    (row) => row.accountId === snapshot.accountId && row.accountScopeConfirmed,
  );
  const groups = new Map<string, { symbol: string; currency: string }>();
  for (const row of positions.filter((row) => ['STK', 'STOCK'].includes(String(row.assetClass)))) {
    if (text(row.symbol) && text(row.currency))
      groups.set(`${row.symbol}:${row.currency}`, {
        symbol: String(row.symbol),
        currency: String(row.currency),
      });
  }
  for (const row of bound)
    groups.set(`${row.symbol}:${row.currency}`, { symbol: row.symbol, currency: row.currency });
  for (const row of positions) {
    const symbol = text(row.underlyingSymbol);
    const currency = text(row.currency);
    if (
      ['OPT', 'OPTION'].includes(String(row.assetClass)) &&
      symbol &&
      currency &&
      fixed(row.quantity) !== 0n
    )
      groups.set(`${symbol}:${currency}`, { symbol, currency });
  }
  const reservations = rows(snapshot.data.stockReservations);
  const reservationIds = new Set(reservations.map((row) => text(row.id)));
  const reservationsKnown =
    coverage.stockReservationsComplete === true &&
    Array.isArray(snapshot.data.stockReservations) &&
    reservationIds.size === reservations.length &&
    !reservationIds.has(null) &&
    !shortOptions.some((row) => reservationIds.has(row.instrumentId)) &&
    reservations.every(
      (row) =>
        text(row.symbol) &&
        text(row.currency) &&
        fixed(row.shares) !== null &&
        fixed(row.shares)! >= 0n,
    );
  const unassignedOption =
    malformedOptionQuantity ||
    shortOptions.some((row) => !row.underlyingSymbol || !row.currency || !row.right);
  const holdings = [...groups.values()].map(({ symbol, currency }) => {
    const missing: string[] = [];
    const candidates = bound.filter((row) => row.symbol === symbol && row.currency === currency);
    const cost = candidates.length === 1 ? candidates[0] : undefined;
    const n = fixed(cost?.nominalCost);
    const premium = fixed(cost?.netPremium);
    const q = fixed(cost?.shares);
    const validCost =
      n !== null && n >= 0n && premium !== null && q !== null && q >= 0n && (q !== 0n || n === 0n);
    if (!validCost) missing.push('没有唯一、已确认账户归属的有效账本成本');
    const stock = positions.filter(
      (row) =>
        ['STK', 'STOCK'].includes(String(row.assetClass)) &&
        row.symbol === symbol &&
        row.currency === currency,
    );
    const brokerQ =
      stock.length === 1
        ? fixed(stock[0]?.quantity)
        : stock.length === 0 && positionSetKnown
          ? 0n
          : null;
    const broker = stock.length === 1 ? stock[0] : undefined;
    if (brokerQ === null || brokerQ < 0n) missing.push('券商股票数量未知、重复或为卖空');
    if (validCost && brokerQ !== q) missing.push('账本Q与券商股数不一致，等待核对');
    const relevant = shortOptions.filter(
      (row) => row.underlyingSymbol === symbol && row.currency === currency,
    );
    const calls = relevant.filter((row) => row.right === 'CALL');
    const puts = relevant.filter((row) => row.right === 'PUT');
    const known = positionSetKnown && !unassignedOption;
    const complete = (items: typeof shortOptions): boolean =>
      known && items.every((row) => row.missing.length === 0);
    const covered = complete(calls)
      ? calls.reduce(
          (sum, row) => sum + (fixed(row.contracts)! * fixed(row.multiplier)!) / SCALE,
          0n,
        )
      : null;
    const demand = complete(puts)
      ? puts.reduce(
          (sum, row) =>
            sum +
            (((fixed(row.contracts)! * fixed(row.multiplier)!) / SCALE) * fixed(row.strike)!) /
              SCALE,
          0n,
        )
      : null;
    const reserved = reservationsKnown
      ? reservations
          .filter((row) => row.symbol === symbol && row.currency === currency)
          .reduce((sum, row) => sum + fixed(row.shares)!, 0n)
      : null;
    if (!known || covered === null || demand === null) missing.push('持仓或期权义务信息不完整');
    if (reserved === null) missing.push('股票出售与其他占用的完整预留清单未知');
    const available =
      validCost &&
      brokerQ === q &&
      brokerQ !== null &&
      brokerQ >= 0n &&
      covered !== null &&
      reserved !== null
        ? brokerQ - covered - reserved
        : null;
    if (available !== null && available < 0n) missing.push('已知覆盖义务超过股数');
    return {
      symbol,
      currency,
      nominalCost: validCost ? formatted(n) : null,
      netPremium: validCost ? formatted(premium) : null,
      shares: validCost ? formatted(q) : null,
      actualCostPerShare: validCost && q! > 0n ? formatted(((n! - premium!) * SCALE) / q!) : null,
      brokerShares: formatted(brokerQ),
      brokerCostBasis: formatted(fixed(broker?.brokerCostBasis)),
      brokerCostUnit: text(broker?.costBasisUnit),
      coveredShares: formatted(covered),
      otherReservedShares: formatted(reserved),
      availableShares: formatted(available),
      shortPutCashObligation: formatted(demand),
      missing,
    };
  });
  return {
    accountId: snapshot.accountId,
    snapshotId: snapshot.id,
    ledgerRevision: ledger?.revision ?? null,
    ledgerAsOf: null,
    source: snapshot.source,
    asOf: snapshot.asOf,
    receivedAt: snapshot.receivedAt,
    holdings,
    shortOptions,
    missing: [
      ...(!positionSetKnown ? ['持仓完整性或时点未知'] : []),
      ...(unassignedOption ? ['存在无法归属或数量未知的期权，不能确定全部义务'] : []),
      ...(!ledger ? ['账本数据未取得'] : []),
    ],
    tradingAuthority: false as const,
  };
}

/** Exact calculation result; unknown values retain their nullable representation. */
export type WheelBriefReport = {
  accountId: string;
  snapshotId: string;
  ledgerRevision: number | null;
  ledgerAsOf: null;
  source: string | null;
  asOf: string | null;
  receivedAt: string | null;
  holdings: {
    symbol: string;
    currency: string;
    nominalCost: string | null;
    netPremium: string | null;
    shares: string | null;
    actualCostPerShare: string | null;
    brokerShares: string | null;
    brokerCostBasis: string | null;
    brokerCostUnit: string | null;
    coveredShares: string | null;
    otherReservedShares: string | null;
    availableShares: string | null;
    shortPutCashObligation: string | null;
    missing: string[];
  }[];
  shortOptions: {
    instrumentId: string;
    symbol: string | null;
    underlyingSymbol: string | null;
    currency: string | null;
    right: 'CALL' | 'PUT' | null;
    contracts: string | null;
    multiplier: string | null;
    strike: string | null;
    expiration: string | null;
    standardDeliverableVerified: boolean;
    missing: string[];
  }[];
  missing: string[];
  tradingAuthority: false;
};
