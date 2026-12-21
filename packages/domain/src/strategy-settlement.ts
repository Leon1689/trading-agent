interface Position {
  symbol: string;
  quantity: number;
}
interface CheckInput {
  versionId: string;
  accountLabel: string;
  cashFlows: string;
  cashFlowAdjustment?: { flows: readonly { date: string; amountCents: number; id: string }[] };
  points: readonly { date: string; cashCents: number; positions: readonly Position[] }[];
  trades: readonly (Position & { date: string; executionId: string; feeCents: number })[];
  settlement?: {
    versionId: string;
    accountLabel: string;
    instruments: readonly (
      | { symbol: string; assetClass: 'STOCK' | 'ETF' }
      | {
          symbol: string;
          assetClass: 'OPTION';
          underlying: string;
          expiration: string;
          right: 'CALL' | 'PUT';
          strike: string;
          multiplier: number;
        }
    )[];
    executions: readonly { executionId: string; priceCents: number }[];
    otherCash: readonly { date: string; amountCents: number; id: string; kind: string }[];
  };
}
const scale = 100000000n;
/** Convert the canonical decimal (including exponent notation) to exact 1e-8 shares. */
export function strategyQuantityUnits(quantity: number): bigint | null {
  if (!Number.isFinite(quantity) || Math.abs(quantity) > Number.MAX_SAFE_INTEGER || quantity === 0)
    return null;
  const [mantissa = '0', exponent = '0'] = Math.abs(quantity).toString().split('e');
  const [whole = '0', fraction = ''] = mantissa.split('.');
  const power = 8 + Number(exponent) - fraction.length;
  if (power < 0) return null;
  return BigInt(whole + fraction) * 10n ** BigInt(power) * (quantity < 0 ? -1n : 1n);
}
function invalid(): never {
  throw new Error('INVALID_SETTLEMENT');
}
function check(input: CheckInput): void {
  const proof = input.settlement;
  if (!proof) return;
  if (proof.versionId !== input.versionId || proof.accountLabel !== input.accountLabel) invalid();
  if (input.cashFlows !== 'NONE_CONFIRMED' && !input.cashFlowAdjustment) invalid();
  const first = input.points[0];
  const last = input.points.at(-1);
  if (!first || !last) invalid();
  const instruments = new Map(proof.instruments.map((row) => [row.symbol, row]));
  if (instruments.size !== proof.instruments.length) invalid();
  const instrumentKeys = new Set<string>();
  for (const i of proof.instruments) {
    const key =
      i.assetClass === 'OPTION'
        ? JSON.stringify([i.underlying, i.expiration, i.right, i.strike])
        : JSON.stringify([i.assetClass, i.symbol]);
    if (instrumentKeys.has(key)) invalid();
    instrumentKeys.add(key);
  }
  const seen = new Set<string>();
  function position(p: Position, date: string): bigint {
    const asset = instruments.get(p.symbol);
    const n = strategyQuantityUnits(p.quantity);
    if (!asset || n === null) invalid();
    if (asset.assetClass === 'OPTION' && (n % scale !== 0n || date > asset.expiration)) invalid();
    seen.add(p.symbol);
    return n;
  }
  const prices = new Map(proof.executions.map((e) => [e.executionId, BigInt(e.priceCents)]));
  if (prices.size !== proof.executions.length || prices.size !== input.trades.length) invalid();
  const quantities = new Map(first.positions.map((p) => [p.symbol, position(p, first.date)]));
  const flows = new Map<string, bigint>();
  const refs = new Set<string>();
  for (const entry of [...(input.cashFlowAdjustment?.flows ?? []), ...proof.otherCash]) {
    if (entry.date <= first.date || entry.date > last.date || refs.has(entry.id)) invalid();
    refs.add(entry.id);
    flows.set(entry.date, (flows.get(entry.date) ?? 0n) + BigInt(entry.amountCents));
  }
  for (const movement of proof.otherCash) {
    if ((movement.kind === 'TAX' || movement.kind === 'FEE') && movement.amountCents >= 0)
      invalid();
  }
  const days = [...flows.keys()].sort();
  let movementIndex = 0;
  let tradeIndex = 0;
  let cash = BigInt(first.cashCents);
  for (const point of input.points.slice(1)) {
    for (; movementIndex < days.length; movementIndex++) {
      const date = days[movementIndex];
      if (!date || date > point.date) break;
      cash += flows.get(date) ?? 0n;
    }
    for (; tradeIndex < input.trades.length; tradeIndex++) {
      const trade = input.trades[tradeIndex];
      if (!trade || trade.date > point.date) break;
      if (trade.date <= first.date || refs.has(trade.executionId)) invalid();
      refs.add(trade.executionId);
      const price = prices.get(trade.executionId);
      if (price === undefined) invalid();
      const q = position(trade, trade.date);
      const asset = instruments.get(trade.symbol);
      const signedGross = q * price * BigInt(asset?.assetClass === 'OPTION' ? asset.multiplier : 1);
      if (signedGross % scale !== 0n) invalid();
      cash -= signedGross / scale + BigInt(trade.feeCents);
      const next = (quantities.get(trade.symbol) ?? 0n) + q;
      if (next === 0n) quantities.delete(trade.symbol);
      else quantities.set(trade.symbol, next);
    }
    if (cash !== BigInt(point.cashCents) || quantities.size !== point.positions.length) invalid();
    for (const p of point.positions)
      if (quantities.get(p.symbol) !== position(p, point.date)) invalid();
  }
  if (tradeIndex !== input.trades.length || seen.size !== instruments.size) invalid();
}
/** Only checks internal consistency. Caller validates the observed series and source identity separately. */
export function settlementIssue(input: CheckInput): string | null {
  try {
    check(input);
    return null;
  } catch (error) {
    if (error instanceof Error && error.message === 'INVALID_SETTLEMENT')
      return '成交价格、持仓、合约、现金收支或策略归属无法逐期核对，请核对原始记录。';
    throw error;
  }
}
