import { z } from 'zod';
import { accountIdSchema } from '../../contracts/src/account-id.ts';
import { decimal, instant, isObject, reject, scrub, upstreamObject } from './provider-values.ts';
import type { ProviderRow } from './provider-values.ts';

export function sourceAccount(row: Record<string, unknown>): string | null {
  const ids = [
    row.account,
    row.acct,
    row.accountId,
    row.acctId,
    row.acctcode,
    row.acctCode,
    row.accountCode,
    row.account_id,
    row.acct_id,
    isObject(row.accountcode) ? row.accountcode.value : row.accountcode,
  ].filter((x) => x != null);
  if (!ids.length) return null;
  const id = accountIdSchema.safeParse(ids[0]);
  if (!id.success || ids.some((x) => x !== id.data))
    reject('UPSTREAM_SCHEMA', 'Broker row account aliases are inconsistent', 502);
  return id.data;
}

/** Check all retained fields, including unprojected raw metadata. The wire decoder bounds depth. */
export function assertIbkrOwner(value: unknown, accountId: string): void {
  if (Array.isArray(value)) {
    for (const child of value) assertIbkrOwner(child, accountId);
  } else if (isObject(value)) {
    if ((sourceAccount(value) ?? accountId) !== accountId)
      reject('UPSTREAM_SCHEMA', 'Broker response contains a different account', 502);
    for (const child of Object.values(value)) assertIbkrOwner(child, accountId);
  }
}

export function ibkrInstant(value: unknown): string | null {
  if (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value)))
    return /^[1-9]\d{9}(?:\d{3})?$/.test(String(value)) ? instant(Number(value)) : null;
  return instant(value);
}

export function ibkrContractId(value: unknown): string | null {
  if (value == null || value === 0 || value === '0') return null;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value === 'string' && /^[1-9]\d{0,31}$/.test(value)) return value;
  reject('UPSTREAM_SCHEMA', 'Invalid IBKR contract identity', 502);
}

const calendar = z.iso.date();
function ibkrExpiry(row: ProviderRow): string | null {
  const dates = new Set<string>();
  for (const field of [row.expiry, row.maturityDate, row.maturity]) {
    if (field == null || field === '') continue;
    if (typeof field !== 'string' && typeof field !== 'number') return null;
    const day = String(field).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
    if (!calendar.safeParse(day).success) return null;
    dates.add(day);
  }
  if (dates.size > 1) reject('UPSTREAM_SCHEMA', 'Conflicting IBKR expiration dates', 502);
  return dates.values().next().value ?? null;
}

export function ibkrOrder(row: ProviderRow): ProviderRow {
  const order = upstreamObject(scrub(row));
  if (
    order.currency == null &&
    typeof order.cashCcy === 'string' &&
    /^[A-Z]{3}$/.test(order.cashCcy)
  )
    order.currency = order.cashCcy;
  if (
    order.price == null &&
    typeof order.orderType === 'string' &&
    ['LMT', 'LIMIT', 'Limit'].includes(order.orderType)
  )
    order.price = decimal(order.limitPrice);
  order.asOf = ibkrInstant(row.lastExecutionTime_r ?? row.asOf);
  return order;
}

export function ibkrPosition(row: ProviderRow): ProviderRow & { instrumentId: string | null } {
  return {
    instrumentId: ibkrContractId(row.conid),
    symbol: row.ticker ?? row.contractDesc ?? null,
    quantity: decimal(row.position),
    currency: row.currency ?? null,
    brokerCostBasis: decimal(row.avgCost),
    costBasisUnit: 'broker_avgCost_native',
    averagePrice: decimal(row.avgPrice),
    marketPrice: decimal(row.mktPrice),
    marketValue: decimal(row.mktValue),
    ...(row.asOf == null ? {} : { asOf: ibkrInstant(row.asOf) }),
    assetClass: row.assetClass ?? null,
    multiplier: decimal(row.multiplier),
    expiration:
      row.assetClass === 'OPT' || row.assetClass === 'OPTION'
        ? ibkrExpiry(row)
        : (row.expiry ?? null),
    strike: decimal(row.strike),
    right: row.putOrCall ?? null,
    exerciseStyle: row.exerciseStyle ?? null,
    raw: scrub(row),
  };
}
