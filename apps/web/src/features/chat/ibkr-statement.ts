import { isIbkrPaperAccountId } from '../../../../../packages/contracts/src/account-id.ts';
import { PaperCloseDaySchema } from '../../../../../packages/contracts/src/strategy-paper-close.ts';
import type { PaperCloseDay } from '../../../../../packages/contracts/src/strategy-paper-close.ts';

import {
  invalid,
  date,
  statementDate,
  months,
  cents,
  rows,
  scaled,
  limit,
  readPaperCsv,
} from '../../shared/paper-csv.ts';
function option(text: string): string {
  const occ = /^([A-Z]{1,6}) {0,5}(\d\d)(\d\d)(\d\d)([CP])(\d{8})$/.exec(text);
  if (occ) {
    date('20' + occ[2], Number(occ[3]) - 1, occ[4]!);
    if (BigInt(occ[6]!) === 0n) invalid();
    return text.replaceAll(' ', '');
  }
  const parts = /^([A-Z]{1,6}) +(\d\d)([A-Z]{3})(\d\d) +(\d{1,5}(?:\.\d{1,3})?) +([CP])$/.exec(
    text,
  );
  if (!parts) return invalid();
  const expiry = date(
    '20' + parts[4],
    months.findIndex((m) => m.slice(0, 3).toUpperCase() === parts[3]),
    parts[2]!,
  );
  const strike = scaled(parts[5]!, 3);
  if (strike < 1n) invalid();
  return (
    parts[1]! + expiry.slice(2).replaceAll('-', '') + parts[6] + String(strike).padStart(8, '0')
  );
}

function assetClass(text: string): 'STK' | 'OPT' | null {
  if (['Stocks', 'Stock'].includes(text)) return 'STK';
  if (['Equity and Index Options', 'Options'].includes(text)) return 'OPT';
  return null;
}
export function parsePaperStatement(input: string, accountId: string): PaperCloseDay {
  if (!isIbkrPaperAccountId(accountId)) invalid();
  const headers = new Map<string, string[]>();
  const fields = new Map<string, string>();
  const totals = new Map<string, { net: number; long: bigint; short: bigint }>();
  const positions: NonNullable<PaperCloseDay['positions']> = [];
  let returnSection: 'none' | 'expect-value' | 'closed' = 'none';
  const byAsset = {
    STK: { long: 0n, short: 0n },
    OPT: { long: 0n, short: 0n },
  };
  for (const row of rows(input)) {
    const section = row[0]!;
    if (
      ![
        'Statement',
        'Account Information',
        'Net Asset Value',
        'Open Positions',
        'Change in NAV',
      ].includes(section)
    )
      continue;
    // Some exports append an account-wide return under the same NAV heading.
    // It never substitutes for strategy performance calculated from daily values.
    if (returnSection === 'expect-value') {
      if (
        section !== 'Net Asset Value' ||
        row[1] !== 'Data' ||
        row.length !== 3 ||
        !/^(?:-?\d+(?:\.\d+)?%|N\/A)$/.test(row[2]!)
      )
        invalid();
      returnSection = 'closed';
      continue;
    }
    if (section === 'Net Asset Value' && returnSection === 'closed') invalid();
    if (
      section === 'Net Asset Value' &&
      row[1] === 'Header' &&
      row.length === 3 &&
      row[2] === 'Time Weighted Rate of Return'
    ) {
      if (!totals.has('Total')) invalid();
      returnSection = 'expect-value';
      continue;
    }
    if (row[1] === 'Header') {
      if (headers.has(section) || new Set(row).size !== row.length) invalid();
      headers.set(section, row);
      continue;
    }
    const header = headers.get(section);
    if (!header) invalid();
    if (row[1] === 'Total' || row[1] === 'SubTotal') continue;
    if (row[1] !== 'Data' || row.length !== header.length) invalid();
    const column = (key: string): string => row[header.indexOf(key)] ?? invalid();
    if (section === 'Change in NAV') {
      const key = column('Field Name');
      if (
        ['Deposits & Withdrawals', 'Deposits and Withdrawals', 'Deposits/Withdrawals'].includes(key)
      ) {
        if (fields.has('flow')) invalid();
        fields.set('flow', column('Field Value'));
      } else if (/deposit|withdraw|transfer/i.test(key) && cents(column('Field Value')) !== 0)
        invalid();
    } else if (section === 'Statement' || section === 'Account Information') {
      const key = section + '/' + column('Field Name');
      if (
        [
          'Statement/Title',
          'Statement/Period',
          'Account Information/Account',
          'Account Information/Base Currency',
        ].includes(key)
      ) {
        if (fields.has(key)) invalid();
        fields.set(key, column('Field Value'));
      }
    } else if (section === 'Net Asset Value') {
      const name = column('Asset Class');
      const key = assetClass(name) ?? name;
      const value = cents(column('Current Total'));
      const long = BigInt(cents(column('Current Long')));
      const short = BigInt(cents(column('Current Short')));
      if (
        totals.has(key) ||
        long < 0n ||
        short > 0n ||
        long + short !== BigInt(value) ||
        (!['Cash', 'Total', 'STK', 'OPT'].includes(key) && (long !== 0n || short !== 0n))
      )
        invalid();
      totals.set(key, { net: value, long, short });
    } else {
      const asset = assetClass(column('Asset Category'));
      if (
        !asset ||
        column('DataDiscriminator') !== 'Summary' ||
        column('Currency') !== 'USD' ||
        scaled(column('Mult'), 0) !== (asset === 'OPT' ? 100n : 1n)
      )
        invalid();
      const symbol = column('Symbol');
      const marketValueCents = cents(column('Value'));
      const quantity = scaled(column('Quantity'), 8);
      const price = scaled(column('Close Price'), 12);
      const multiplier = asset === 'OPT' ? 100n : 1n;
      // Require exact cents. Unspecified rounding or nonstandard multipliers need manual review.
      if (price < 0n || quantity * price * multiplier !== BigInt(marketValueCents) * 10n ** 18n)
        invalid();
      byAsset[asset][quantity > 0n ? 'long' : 'short'] += BigInt(marketValueCents);
      positions.push({
        asset,
        symbol: asset === 'OPT' ? option(symbol) : symbol,
        quantityE8: String(quantity),
        marketValueCents,
      });
    }
  }
  if (
    returnSection === 'expect-value' ||
    fields.get('Statement/Title') !== 'Activity Statement' ||
    fields.get('Account Information/Account') !== accountId ||
    fields.get('Account Information/Base Currency') !== 'USD'
  )
    invalid();
  const cash = totals.get('Cash') ?? invalid();
  const nav = totals.get('Total') ?? invalid();
  const cashCents = cash.net;
  const valueCents = nav.net;
  for (const side of ['long', 'short'] as const) {
    const st = totals.get('STK')?.[side] ?? 0n;
    const opt = totals.get('OPT')?.[side] ?? 0n;
    if (
      cash[side] + st + opt !== nav[side] ||
      (positions.length > 0 && (st !== byAsset.STK[side] || opt !== byAsset.OPT[side]))
    )
      invalid();
  }
  const result = PaperCloseDaySchema.safeParse({
    date: statementDate(fields.get('Statement/Period') ?? ''),
    cashCents,
    valueCents,
    ...(fields.has('flow') ? { netDepositsCents: cents(fields.get('flow')!) } : {}),
    positions: positions.length ? positions : null,
  });
  return result.success ? result.data : invalid();
}
export async function readPaperStatements(
  files: readonly File[],
  accountId: string,
  signal: AbortSignal,
): Promise<PaperCloseDay[]> {
  if (
    !files.length ||
    files.length > 366 ||
    files.some((f) => f.size <= 0 || f.size > limit) ||
    files.reduce((n, f) => n + f.size, 0) > 32 * 1024 * 1024
  )
    invalid();
  const days: PaperCloseDay[] = [];
  const dates = new Set<string>();
  let count = 0;
  for (const file of files) {
    const text = await readPaperCsv(file, signal);
    signal.throwIfAborted();
    const day = parsePaperStatement(text, accountId);
    count += day.positions?.length ?? 0;
    if (count > 5000 || dates.has(day.date)) invalid();
    dates.add(day.date);
    days.push(day);
  }
  return days.sort((a, b) => a.date.localeCompare(b.date));
}
