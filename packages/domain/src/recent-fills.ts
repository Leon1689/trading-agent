import { quantity } from './order-receipt-quantities.ts';

interface ObservedFill {
  execution_id?: unknown;
  executionId?: unknown;
  size?: unknown;
}
export type FillCheck =
  | { state: 'AMBIGUOUS' | 'UNVERIFIED' | 'WINDOW_GAP' | 'NO_RECENT_MATCH' }
  | { state: 'AGREES' | 'DIFFERS' | 'NO_SNAPSHOT'; count: number; quantity: string };

// Each observation is scoped to one selected account. Even if the broker lists
// another row under a different order, a colliding fill ID is not independent.
export const executionFamily = (id: unknown): string | null => {
  if (typeof id !== 'string' || !/^[!-~]{1,180}$/.test(id)) return null;
  // Treat version-like suffixes conservatively. Never pick the largest correction.
  return id.replace(/^(.*\.[^.]+\.[^.]+)\.\d+$/, '$1');
};
export function compareRecentFills(
  rows: readonly ObservedFill[],
  linked: readonly boolean[],
  order: { quantity: number; assetClass: 'STOCK' | 'OPTION' },
  snapshotFill?: string,
): FillCheck {
  const unverified = { state: 'UNVERIFIED' } as const;
  if (rows.length !== linked.length || !Number.isSafeInteger(order.quantity) || order.quantity <= 0)
    return unverified;
  const counts = new Map<string, number>();
  for (const row of rows) {
    for (const name of new Set([row.execution_id, row.executionId].map(executionFamily))) {
      if (name !== null) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  try {
    const target = quantity(snapshotFill);
    const limit = BigInt(order.quantity) * 1000000n;
    if (
      target !== null &&
      (target > limit || (order.assetClass === 'OPTION' && target % 1000000n !== 0n))
    )
      return unverified;
    let sum = 0n;
    let count = 0;
    for (const [i, row] of rows.entries()) {
      if (!linked[i]) continue;
      const name = executionFamily(row.execution_id);
      if (!name) return unverified;
      if (counts.get(name) !== 1) return { state: 'AMBIGUOUS' };
      if (typeof row.size !== 'number' && typeof row.size !== 'string') return unverified;
      const amount = quantity(row.size);
      if (!amount || (order.assetClass === 'OPTION' && amount % 1000000n !== 0n)) return unverified;
      sum += amount;
      if (sum > limit) return unverified;
      count++;
    }
    if (!count) return { state: target !== null && target > 0n ? 'WINDOW_GAP' : 'NO_RECENT_MATCH' };
    const fraction = String(sum % 1000000n)
      .padStart(6, '0')
      .replace(/0+$/, '');
    return {
      state: target === null ? 'NO_SNAPSHOT' : target === sum ? 'AGREES' : 'DIFFERS',
      count,
      quantity: String(sum / 1000000n) + (fraction ? '.' + fraction : ''),
    };
  } catch {
    return unverified;
  }
}
