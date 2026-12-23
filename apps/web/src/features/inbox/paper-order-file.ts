import { z } from 'zod';
import {
  PaperOrderSchema,
  ClientOrderIdSchema,
  PaperOrderIdSchema,
} from '../../../../../packages/contracts/src/ibkr-paper.ts';
import { invalid, rows, scaled, statementDate } from '../../shared/paper-csv.ts';

const original = z.object({
  mode: z.literal('IBKR_PAPER'),
  synthetic: z.literal(false),
  clientOrderId: ClientOrderIdSchema,
  brokerOrderId: PaperOrderIdSchema,
  fields: PaperOrderSchema,
  budgetSubmittedAt: z.iso.datetime().optional(),
  createdAt: z.iso.datetime().optional(),
});
const columns = [
  'AccountId',
  'TradeDate',
  'AssetClass',
  'Currency',
  'Symbol',
  'Conid',
  'Buy/Sell',
  'Quantity',
  'TradePrice',
  'IBCommission',
  'IBCommissionCurrency',
  'OrderReference',
  'IBExecID',
];
export const executionTemplate = columns.join(',');
type Original = z.infer<typeof original>;
type Rows = Generator<string[]>;
export type FileClue =
  | { kind: 'UNLINKED' | 'NO_MATCH' | 'NO_TRADES'; date: string }
  | { kind: 'REFERENCE'; date: string; count: number; shares: string; commission: string };

function checkDate(day: string, order: Original, today: string): string {
  const stamp = order.budgetSubmittedAt ?? order.createdAt;
  const earliest = stamp ? new Date(Date.parse(stamp) - 86400000).toISOString().slice(0, 10) : null;
  if (!z.iso.date().safeParse(day).success || day > today || (earliest && day < earliest))
    invalid();
  return day;
}
function units(value: bigint): string {
  const n = value < 0n ? -value : value;
  const frac = String(n % 1000000n)
    .padStart(6, '0')
    .replace(/0+$/, '');
  return (value < 0n ? '-' : '') + String(n / 1000000n) + (frac ? '.' + frac : '');
}
// A statement can show same-direction activity without identifying the order.
function activity(table: Rows, order: Original, today: string): FileClue {
  const headers = new Map<string, string[]>();
  const fields = new Map<string, string>();
  let related = false;
  let trades = 0;
  for (const row of table) {
    const section = row[0]!;
    if (!['Statement', 'Account Information', 'Trades'].includes(section)) continue;
    if (row[1] === 'Header') {
      if (headers.has(section) || new Set(row).size !== row.length) invalid();
      headers.set(section, row);
      continue;
    }
    if (row[1] === 'SubTotal' || row[1] === 'Total') continue;
    const header = headers.get(section);
    if (!header || row[1] !== 'Data' || row.length !== header.length) invalid();
    const get = (key: string): string => row[header.indexOf(key)] ?? invalid();
    if (section !== 'Trades') {
      const key = section + '/' + get('Field Name');
      if (
        [
          'Statement/Period',
          'Statement/Title',
          'Account Information/Account',
          'Account Information/Base Currency',
        ].includes(key)
      ) {
        if (fields.has(key)) invalid();
        fields.set(key, get('Field Value'));
      }
      continue;
    }
    if (++trades > 10000) invalid();
    if (
      !['Stock', 'Stocks'].includes(get('Asset Category')) ||
      get('Symbol') !== order.fields.symbol
    )
      continue;
    if (
      get('Currency') !== 'USD' ||
      !['Order', 'Trade', 'Execution'].includes(get('DataDiscriminator'))
    )
      invalid();
    const quantity = scaled(get('Quantity'), 8);
    if (!quantity) invalid();
    if (quantity > 0n === (order.fields.side === 'BUY')) related = true;
  }
  if (
    fields.get('Statement/Title') !== 'Activity Statement' ||
    fields.get('Account Information/Account') !== order.fields.accountId ||
    fields.get('Account Information/Base Currency') !== 'USD'
  )
    invalid();
  const date = checkDate(statementDate(fields.get('Statement/Period') ?? ''), order, today);
  return { kind: related ? 'UNLINKED' : trades ? 'NO_MATCH' : 'NO_TRADES', date };
}

// Explicit local layout. Never treat the reporting order ID as a gateway order ID.
// Only execution rows carrying the frozen client reference can contribute to this sum.
function executions(header: string[], table: Rows, order: Original, today: string): FileClue {
  if (header.length !== columns.length || !columns.every((c) => header.includes(c))) invalid();
  const seen = new Set<string>();
  const f = order.fields;
  let day = '';
  let count = 0;
  let shares = 0n;
  let commission = 0n;
  for (const row of table) {
    if (row.length !== header.length || seen.size >= 10000) invalid();
    const get = (key: string): string => row[header.indexOf(key)] ?? invalid();
    const date = checkDate(get('TradeDate'), order, today);
    if (get('AccountId') !== f.accountId || (day && day !== date)) invalid();
    day = date;
    const id = get('IBExecID');
    if (!/^[!-~]{1,180}$/.test(id)) invalid();
    const family = id.replace(/^(.*[.][^.]+[.][^.]+)[.]\d+$/, '$1');
    if (seen.has(family)) invalid();
    seen.add(family);
    if (get('OrderReference') !== order.clientOrderId) {
      if (
        !get('OrderReference') &&
        (get('Symbol') === f.symbol || get('Conid') === String(f.conid))
      )
        invalid();
      continue;
    }
    if (
      get('Currency') !== 'USD' ||
      get('IBCommissionCurrency') !== 'USD' ||
      get('AssetClass') !== 'STK' ||
      get('Symbol') !== f.symbol ||
      get('Buy/Sell') !== f.side ||
      get('Conid') !== String(f.conid)
    )
      invalid();
    const price = scaled(get('TradePrice'), 10);
    const limit = scaled(f.limitPrice, 10);
    const qty = scaled(get('Quantity'), 6);
    if (
      price <= 0n ||
      (f.side === 'BUY' ? price > limit : price < limit) ||
      !qty ||
      qty > 0n !== (f.side === 'BUY')
    )
      invalid();
    shares += qty > 0n ? qty : -qty;
    if (shares > BigInt(f.quantity) * 1000000n) invalid();
    commission += scaled(get('IBCommission'), 6);
    count++;
  }
  if (!day) invalid();
  return count
    ? { kind: 'REFERENCE', date: day, count, shares: units(shares), commission: units(commission) }
    : { kind: 'NO_MATCH', date: day };
}

export function orderFileClue(
  input: string,
  record: unknown,
  selected: string,
  today: string,
): FileClue {
  const order = original.safeParse(record).data;
  if (
    !order ||
    order.fields.assetClass !== 'STOCK' ||
    order.fields.accountId !== selected ||
    !z.iso.date().safeParse(today).success
  )
    invalid();
  const table = rows(input);
  const first = table.next();
  if (first.done) invalid();
  if (first.value[0] === 'Statement') return activity(rows(input), order, today);
  return executions(first.value, table, order, today);
}
