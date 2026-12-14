/** A public reminder can read exactly one typed source. It has no order capability. */
export type PublicAlertOperation =
  'market.twseStocks' | 'market.policy' | 'market.disclosures' | 'predict.orderbook';
export type PublicAlertTarget =
  | { kind: 'TWSE_CLOSE'; code: string; maxLagDays: number; thresholdText: string }
  | {
      kind: 'EVENTS';
      requested: { category: 'MACRO' | 'INDUSTRY' } | { cik: string; symbol: string };
      since: string;
      lookbackHours: number;
      keyword: string | null;
    }
  | {
      kind: 'CLOB';
      marketId: string;
      outcomeIndex: number;
      outcomeLabel: string;
      side: 'ask' | 'bid';
      thresholdText: string;
    };

export function compareObserved(left: string, right: string): number {
  const fixed = (s: string): bigint => {
    const [integer = '0', fraction = ''] = s.split('.');
    return BigInt(integer + fraction.padEnd(28, '0'));
  };
  const diff = fixed(left) - fixed(right);
  return diff === 0n ? 0 : diff > 0n ? 1 : -1;
}
