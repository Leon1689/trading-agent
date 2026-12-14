import { AlphaOptionsQuerySchema } from '../../../../../packages/contracts/src/alpha-options.ts';
type Field = string | undefined;
interface Filters {
  raw: (name: string) => Field;
  filters: {
    side: Field;
    sort: Field;
    expiryFrom: Field;
    expiryThrough: Field;
    minDte: number | undefined;
    maxDte: number | undefined;
    minVolume: Field;
    minOI: Field;
    maxSpread: Field;
    twoSided: boolean;
    size: number | undefined;
    limit: number | undefined;
    page: number;
    snapshot: Field;
  };
}
export function readDailyFilters(form: FormData, page: number, snapshot?: string): Filters {
  const raw = (name: string): string | undefined => {
    if (form.getAll(name).length > 1) return 'INVALID_FIELD';
    const text = form.get(name);
    return text === null
      ? undefined
      : typeof text === 'string'
        ? text.trim() || undefined
        : 'INVALID_FIELD';
  };
  const whole = (name: string): number | undefined => {
    const s = raw(name);
    if (s === undefined) return;
    return /^(?:0|[1-9][0-9]{0,4})$/.test(s) ? Number(s) : Number.NaN;
  };
  return {
    raw,
    filters: {
      side: raw('side'),

      sort: raw('sort'),
      expiryFrom: raw('expiryFrom'),
      expiryThrough: raw('expiryThrough'),
      minDte: whole('minDte'),
      maxDte: whole('maxDte'),
      minVolume: raw('minVolume'),
      minOI: raw('minOI'),
      maxSpread: raw('maxSpread'),
      twoSided: form.has('twoSided'),
      size: whole('size'),
      limit: whole('limit'),
      page,
      snapshot,
    },
  };
}
export function alphaInput(
  form: FormData,
  page: number,
  snapshot?: string,
): ReturnType<typeof AlphaOptionsQuerySchema.safeParse> {
  const { raw, filters } = readDailyFilters(form, page, snapshot);
  return AlphaOptionsQuerySchema.safeParse({
    ...filters,
    symbol: raw('symbol')?.toUpperCase(),
    tradingDay: raw('tradingDay'),
    strikeFrom: raw('strikeFrom'),
    strikeThrough: raw('strikeThrough'),
    minBidSize: raw('minBidSize'),
    minAskSize: raw('minAskSize'),
  });
}
