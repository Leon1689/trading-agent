import type { LedgerState, LongOptionReceipt } from './options-ledger-types.ts';
import { validLedgerDate } from './ledger-opening-coverage.ts';
import { ledgerSourceKey, ledgerTradeSources } from './ledger-source.ts';

export function longOptionNet(row: LongOptionReceipt): bigint {
  return (
    (row.side === 'BUY_OPEN'
      ? -BigInt(row.grossCents)
      : row.side === 'SELL_CLOSE'
        ? BigInt(row.grossCents)
        : 0n) - BigInt(row.feesCents)
  );
}

interface Totals {
  bought: bigint;
  sold: bigint;
  fees: bigint;
  net: bigint;
  contracts: number;
  lastDate: string | null;
}
export function emptyLongTotals(): Totals {
  return { bought: 0n, sold: 0n, fees: 0n, net: 0n, contracts: 0, lastDate: null };
}

/** Replay in recorded order. A sale cannot borrow lots from a different contract, account or later buy.
 * The stock baseline may move forward after an assignment. The inclusive opening cutoff remains fixed.
 */
export function longOptionBook(
  state: LedgerState,
  fail: (message: string) => never,
): {
  totals: Map<string, Totals>;
  remaining: Map<string, number>;
} {
  const totals = new Map<string, Totals>();
  const remaining = new Map<string, number>();
  const lastDays = new Map<string, string>();
  const symbols = new Map<string, string>();
  const accounts = new Map<string, string>();
  const seen = new Set<string>();
  if (!state.longOptionEvents?.length) return { totals, remaining };
  for (const trade of state.trades) {
    for (const source of ledgerTradeSources(trade)) {
      seen.add(ledgerSourceKey(source));
      const old = accounts.get(trade.symbol);
      if (old && old !== source.accountId) fail('同标的包含多个来源账户。');
      accounts.set(trade.symbol, source.accountId);
    }
  }
  for (const row of state.longOptionEvents) {
    const position = state.positions[row.symbol];
    if (
      !position?.openingCoverage ||
      !validLedgerDate(row.asOf) ||
      row.asOf <= position.openingCoverage.throughDate
    )
      fail('买入期权须先声明期初覆盖，交易不得计入已覆盖期间。');
    const key = ledgerSourceKey(row.source);
    if (seen.has(key)) fail('来源事件已计入期权或交割。');
    seen.add(key);
    const account = accounts.get(row.symbol);
    if (account && account !== row.source.accountId) fail('买入期权与同标的账户不符。');
    accounts.set(row.symbol, row.source.accountId);
    if (
      !['BUY_OPEN', 'SELL_CLOSE', 'EXPIRE'].includes(row.side) ||
      !row.contractRef.trim() ||
      !Number.isSafeInteger(row.contracts) ||
      row.contracts <= 0 ||
      !Number.isSafeInteger(row.grossCents) ||
      row.grossCents < 0 ||
      !Number.isSafeInteger(row.feesCents) ||
      row.feesCents < 0 ||
      (row.side === 'EXPIRE' ? row.grossCents !== 0 || row.feesCents !== 0 : row.grossCents <= 0)
    )
      fail('买入或卖出金额须为正整数分，到期无价值须为零金额零费用。');
    const contract = row.contractRef;
    if (symbols.has(contract) && symbols.get(contract) !== row.symbol)
      fail('同一期权合约不能跨标的入账。');
    symbols.set(contract, row.symbol);
    if (row.asOf < (lastDays.get(contract) ?? '')) fail('请按同一合约成交顺序逐笔核对。');
    lastDays.set(contract, row.asOf);
    const count =
      (remaining.get(contract) ?? 0) + (row.side === 'BUY_OPEN' ? row.contracts : -row.contracts);
    if (count < 0 || !Number.isSafeInteger(count))
      fail('卖出或到期数量超过同一合约已核对的剩余张数。');
    remaining.set(contract, count);
    const line = totals.get(row.symbol) ?? emptyLongTotals();
    if (row.side === 'BUY_OPEN') line.bought += BigInt(row.grossCents);
    if (row.side === 'SELL_CLOSE') line.sold += BigInt(row.grossCents);
    line.fees += BigInt(row.feesCents);
    line.net += longOptionNet(row);
    line.contracts += row.side === 'BUY_OPEN' ? row.contracts : -row.contracts;
    if (!line.lastDate || line.lastDate < row.asOf) line.lastDate = row.asOf;
    totals.set(row.symbol, line);
  }
  return { totals, remaining };
}
