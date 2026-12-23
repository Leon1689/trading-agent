import { z } from 'zod';
import { conflict, contracts } from '../../domain/src/order-observation.ts';
import { PaperInstrumentSchema } from '../../contracts/src/ibkr-paper.ts';
import { sameCandidateDecimal } from '../../domain/src/option-candidate-screen.ts';
import {
  ibkrOrderTypes,
  type IbkrRuleObservation,
} from '../../contracts/src/ibkr-option-research.ts';
import { reject } from './provider-values.ts';
import type { Terms } from './ibkr-option-fields.ts';

const scope = {
  con_id: z.unknown().optional(),
  conid: z.unknown().optional(),
  conidEx: z.unknown().optional(),
  conidex: z.unknown().optional(),
  instrumentId: z.unknown().optional(),
  accountId: z.unknown().optional(),
  acctId: z.unknown().optional(),
  account: z.unknown().optional(),
  side: z.enum(['BUY', 'SELL']).optional(),
  isBuy: z.union([z.boolean(), z.enum(['true', 'false'])]).optional(),
};
const advertised = z.object({
  ...scope,
  rules: z.object({
    ...scope,
    orderTypes: z.array(z.string().min(1).max(64)).max(160),
    tifTypes: z.array(z.string().min(1).max(512)).max(128).nullish(),
    canTradeAcctIds: z
      .array(z.string().min(1).max(80))
      .min(1)
      .max(512)
      .refine((ids) => new Set(ids).size === ids.length),
    error: z.union([z.literal(''), z.literal(false)]).nullish(),
  }),
  error: z.union([z.literal(''), z.literal(false)]).nullish(),
});
function matchesOption(raw: z.infer<typeof PaperInstrumentSchema>, term: Terms): boolean {
  const occ = raw.local_symbol?.match(/^([A-Z0-9. ]{1,6})(\d{6})([CP])(\d{8})$/);
  if (
    !occ?.[4] ||
    occ[1]?.trim() !== raw.symbol ||
    occ[2] !== term.expiration.slice(2).replaceAll('-', '') ||
    occ[3] !== (term.right === 'CALL' ? 'C' : 'P') ||
    raw.multiplier == null ||
    !sameCandidateDecimal(String(raw.multiplier), term.multiplier)
  )
    return false;
  const price = BigInt(occ[4]);
  return sameCandidateDecimal(
    String(price / 1000n) + '.' + String(price % 1000n).padStart(3, '0'),
    term.strike,
  );
}
/** Contract-level observations only. Do not forward any broker prose, identifiers of owners, or permissions. */
export function observeIbkrOrderTypes(
  raw: unknown,
  target: {
    symbol: string;
    conid: string;
    accountId: string;
    side: 'BUY' | 'SELL';
    option?: Terms;
  },
): IbkrRuleObservation {
  const instrument = PaperInstrumentSchema.safeParse(raw).data;
  const match = advertised.safeParse(raw).data;
  if (
    !instrument ||
    String(instrument.con_id) !== target.conid ||
    instrument.currency !== 'USD' ||
    instrument.symbol !== target.symbol ||
    instrument.instrument_type !== (target.option ? 'OPT' : 'STK') ||
    (target.option &&
      (target.option.conid !== target.conid || !matchesOption(instrument, target.option)))
  )
    reject('CONTRACT_MISMATCH', 'Instrument identity did not match.', 502);
  if (
    !match ||
    !match.rules.orderTypes.length ||
    !match.rules.canTradeAcctIds.includes(target.accountId) ||
    [match, match.rules].some(
      (row) =>
        conflict([...contracts(row), row.con_id], target.conid) ||
        conflict([row.accountId, row.acctId, row.account], target.accountId) ||
        (row.side !== undefined && row.side !== target.side) ||
        (row.isBuy !== undefined && String(row.isBuy) !== String(target.side === 'BUY')),
    )
  )
    reject('RULES_UNAVAILABLE', 'Rule scope was not confirmed.', 502);
  const observed = match.rules;
  const types = ibkrOrderTypes.filter((k) =>
    observed.orderTypes.some((x) => x.toLowerCase() === k),
  );
  const timeInForce = (['DAY', 'GTC'] as const).filter((k) =>
    observed.tifTypes?.some((x) => x.split('/')[0] === k),
  );
  return {
    conid: target.conid,
    asset: target.option ? 'OPTION' : 'STOCK',
    side: target.side,
    types,
    timeInForce,
    approvalAvailable: false,
    ocoVerified: false,
    multiLegVerified: false,
    orderSubmitted: false,
  };
}
