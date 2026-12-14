import {
  OrderStudySpecSchema,
  StudyObservationSchema,
  type OrderStudySpec,
  type StudyObservation,
} from '../../../../../packages/contracts/src/order-study.ts';
import { UiInputError } from '../../shared/input-error.ts';
function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
}
function positive(value: string): number {
  return /^[1-9][0-9]{0,12}$/.test(value) ? Number(value) : 0;
}
export function studySpec(form: FormData, accountId: string): OrderStudySpec {
  const get = (key: string): string => text(form, key);
  function leg(i: number): object {
    const field = (key: string): string => get('leg' + i + '-' + key);
    return {
      conid: positive(field('conid')),
      symbol: field('symbol').toUpperCase(),
      side: field('side'),
      positionEffect: field('positionEffect'),
      assetClass: field('assetClass'),
      ratio: get('kind') === 'COMBO' ? positive(field('ratio')) : 1,
      ...(field('assetClass') === 'OPTION'
        ? {
            right: field('right'),
            strike: field('strike'),
            expiration: field('expiration'),
            multiplier: positive(field('multiplier')),
          }
        : {}),
    };
  }
  const kind = get('kind');
  const threshold = (name: string): object => ({
    trigger: get(name + 'Trigger'),
    limit: get(name + 'Limit'),
  });
  const rule =
    kind === 'COMBO'
      ? {
          kind,
          legs: Array.from({ length: Math.min(9, positive(get('count'))) }, (_, i) => leg(i)),
          netLimit: get('netLimit'),
          netSide: get('netSide'),
          atomic: true,
        }
      : {
          kind,
          leg: leg(0),
          ...(['STOP_LIMIT', 'OCO'].includes(kind) ? { stop: threshold('stop') } : {}),
          ...(['TAKE_PROFIT_LIMIT', 'OCO'].includes(kind) ? { profit: threshold('profit') } : {}),
          ...(kind === 'OCO' ? { mutualExclusion: 'ON_TRIGGER' } : {}),
          ...(kind === 'PRICE_CONDITION'
            ? {
                reference: {
                  symbol: get('referenceSymbol').toUpperCase(),
                  conid: positive(get('referenceConid')),
                  assetClass: 'STOCK',
                },
                operator: get('operator'),
                threshold: get('threshold'),
                limit: get('limit'),
              }
            : {}),
        };
  const result = OrderStudySpecSchema.safeParse({
    accountId,
    name: get('name'),
    units: positive(get('units')),
    environment: 'IBKR_PAPER',
    session: 'REGULAR',
    currency: 'USD',
    fees: get('fees'),
    startsAt: get('startsAt'),
    expiresAt: get('expiresAt'),
    timeInForce: get('timeInForce'),
    maxAgeSeconds: positive(get('maxAgeSeconds')),
    rule,
  });
  if (!result.success)
    throw new UiInputError(
      '请核对合约、比例、触发顺序和时区。期权演练最晚可设到到期日 00:00 UTC，截止时刻起不再触发。',
    );
  return result.data;
}
interface Instrument {
  symbol: string;
  conid: number;
  assetClass: 'STOCK' | 'OPTION';
}
export function studyInstruments(spec: OrderStudySpec): Instrument[] {
  const rule = spec.rule;
  if (rule.kind === 'COMBO') return rule.legs;
  return rule.kind === 'PRICE_CONDITION' && rule.reference.conid !== rule.leg.conid
    ? [rule.leg, rule.reference]
    : [rule.leg];
}
export function studyObservation(
  form: FormData,
  spec: OrderStudySpec,
  eventId: string,
): StudyObservation {
  const get = (key: string): string => text(form, key);
  const prices = studyInstruments(spec).map(({ conid, symbol, assetClass }) => ({
    conid,
    symbol,
    unit: assetClass === 'STOCK' ? 'PER_SHARE' : 'PER_UNDERLYING_UNIT',
    bid: get('bid-' + conid),
    ask: get('ask-' + conid),
    last: get('last-' + conid),
  }));
  const result = StudyObservationSchema.safeParse({
    eventId,
    prices,
    source: get('source'),
    asOf: get('asOf'),
    authority: get('authority'),
    currency: 'USD',
    session: 'REGULAR',
  });
  if (!result.success)
    throw new UiInputError('请补全同一时点的报价和来源。买价不得高于卖价，时间须包含时区。');
  return result.data;
}
export function studyDollars(cents: string): string {
  const amount = cents.replace(/^-/, '').padStart(3, '0');
  return (cents.startsWith('-') ? '−' : '') + amount.slice(0, -2) + '.' + amount.slice(-2) + ' USD';
}
