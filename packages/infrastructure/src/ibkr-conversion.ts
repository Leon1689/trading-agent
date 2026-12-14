import { z } from 'zod';
import { requireConversion as check, currencyUnits } from '../../domain/src/paper-conversion.ts';
import {
  FxQuoteListSchema,
  FxPayloadSchema,
  PairListSchema,
} from '../../contracts/src/ibkr-conversion.ts';
import type { FxPayload } from '../../contracts/src/ibkr-conversion.ts';
import {
  PaperWhatIfSchema,
  ClientOrderIdSchema,
  PaperReplyIdSchema,
} from '../../contracts/src/ibkr-paper.ts';
import {
  ConversionTermsSchema,
  FxInstrumentSchema,
  ConversionEstimateSchema,
} from '../../contracts/src/paper-conversion.ts';
import type {
  ConversionTerms,
  FxInstrument,
  ConversionEstimate,
} from '../../contracts/src/paper-conversion.ts';
import { PreviewFeeSchema } from '../../contracts/src/order-resources.ts';
import type { IbkrPaperTransport } from './ibkr-paper-transport.ts';
import { conversionAccount, observeConversion, fxStamp } from './ibkr-conversion-account.ts';

type Transport = IbkrPaperTransport & {
  session(accountId: string, signal?: AbortSignal): Promise<unknown>;
};
const brokerId = z.string().regex(/^[1-9]\d{0,29}$/);
const limit = (g: Transport, t: ConversionTerms): void => {
  const policy = g.config?.conversionLimits?.find((x) => x.accountId === t.accountId);
  check(
    policy?.targets.includes(t.target) &&
      BigInt(t.debitMinor) + BigInt(policy.feeReserveMinor) <= BigInt(policy.maxDailyDebitMinor),
    'CONVERSION_DISABLED',
    403,
  );
};
function payload(i: FxInstrument, clientOrderId: string): FxPayload {
  const fxQty = Number(i.debitMinor) / 100;
  check(String(currencyUnits(String(fxQty), 2)) === i.debitMinor, 'CONVERSION_AMOUNT');
  return FxPayloadSchema.parse({
    acctId: i.accountId,
    conid: i.conid,
    cOID: clientOrderId,
    ticker: i.pair,
    orderType: 'MKT',
    isCcyConv: true,
    side: 'BUY',
    tif: 'DAY',
    fxQty,
  });
}
async function instrument(
  g: Transport,
  t: ConversionTerms,
  signal: AbortSignal,
): Promise<FxInstrument> {
  const parsed = PairListSchema.safeParse(
    await g.request('GET', '/iserver/currency/pairs', { query: { currency: t.target }, signal }),
  );
  const pair = t.target + '.USD';
  const rows = parsed.data?.[t.target];
  const matches = rows?.filter((x) => x.symbol === pair || x.ccyPair === 'USD');
  const item = matches?.[0];
  check(
    matches?.length === 1 &&
      item &&
      item.ccyPair === 'USD' &&
      item.symbol === pair &&
      rows?.filter((x) => x.conid === item.conid).length === 1,
    'CONVERSION_PAIR',
  );
  return FxInstrumentSchema.parse({ ...t, pair, conid: item.conid });
}
async function quote(
  g: Transport,
  id: number,
  signal: AbortSignal,
): Promise<Pick<ConversionEstimate, 'bid' | 'ask' | 'quoteAt' | 'availability'>> {
  const read = (): Promise<unknown> =>
    g.request('GET', '/iserver/marketdata/snapshot', {
      query: { conids: id, fields: '84,86,6509' },
      signal,
    });
  const raw = await read();
  const warmup = z
    .array(
      z.object({
        conid: z.union([z.string(), z.number()]),
        '84': z.undefined().optional(),
        '86': z.undefined().optional(),
        '6509': z.undefined().optional(),
      }),
    )
    .length(1)
    .safeParse(raw);
  const loaded = FxQuoteListSchema.safeParse(
    warmup.success && String(warmup.data[0]?.conid) === String(id) ? await read() : raw,
  );
  const q = loaded.data?.[0];
  check(q?.conid === id, 'CONVERSION_QUOTE');
  return { bid: q['84'], ask: q['86'], availability: q['6509'], quoteAt: fxStamp(q._updated) };
}
async function cost(
  g: Transport,
  i: FxInstrument,
  previewId: string,
  signal: AbortSignal,
): Promise<Pick<ConversionEstimate, 'feeMinor' | 'feeWarning'>> {
  const parsed = PaperWhatIfSchema.safeParse(
    await g.request('POST', '/iserver/account/' + i.accountId + '/orders/whatif', {
      body: { orders: [payload(i, previewId)] },
      signal,
    }),
  );
  const fee = PreviewFeeSchema.safeParse({ whatIf: parsed.data });
  check(parsed.success && parsed.data.error == null && fee.success, 'CONVERSION_FEE');
  return {
    feeMinor: String(currencyUnits(fee.data.whatIf.amount.commission, 2, true)),
    feeWarning: parsed.data.warn?.trim() || null,
  };
}
export interface PaperConversionGateway {
  estimate(
    raw: unknown,
    previewId: string,
    signal: AbortSignal,
    frozen?: ConversionEstimate,
  ): Promise<unknown>;
  inspect(
    raw: unknown,
    clientOrderId: string,
    id: string | null,
    signal: AbortSignal,
  ): Promise<unknown>;
  submit(
    raw: unknown,
    clientOrderId: string,
    signal: AbortSignal,
    guard: () => void,
  ): Promise<unknown>;
  reply(
    raw: unknown,
    replyId: string,
    confirmed: boolean,
    signal: AbortSignal,
    guard: () => void,
  ): Promise<unknown>;
  cancel(raw: unknown, orderId: string, signal: AbortSignal, guard: () => void): Promise<unknown>;
  session(raw: unknown, signal: AbortSignal): Promise<unknown>;
}
export function createConversionGateway(g: Transport): PaperConversionGateway {
  const verify = async (raw: unknown, signal: AbortSignal): Promise<FxInstrument> => {
    const i = FxInstrumentSchema.parse(raw);
    limit(g, i);
    await g.session(i.accountId, signal);
    return i;
  };
  return {
    async estimate(raw, previewId, signal, frozen) {
      const t = ConversionTermsSchema.parse(raw);
      ClientOrderIdSchema.parse(previewId);
      limit(g, t);
      await g.session(t.accountId, signal);
      const i = await instrument(g, t, signal);
      const funds = await conversionAccount(g, t.accountId, signal);
      const prices = await quote(g, i.conid, signal);
      const fees = frozen
        ? { feeMinor: frozen.feeMinor, feeWarning: frozen.feeWarning }
        : await cost(g, i, previewId, signal);
      const result = ConversionEstimateSchema.safeParse({
        instrument: i,
        ...funds,
        ...prices,
        ...fees,
        isPaper: true,
        source: 'IBKR_PAPER',
        checkedAt: new Date(g.now()).toISOString(),
      });
      check(result.success, 'CONVERSION_QUOTE');
      return result.data;
    },
    session: verify,
    async inspect(raw, client, id, signal) {
      ClientOrderIdSchema.parse(client);
      brokerId.nullable().parse(id);
      const i = await verify(raw, signal);
      return observeConversion(g, i, client, id, signal);
    },
    async submit(raw, client, signal, guard) {
      ClientOrderIdSchema.parse(client);
      const i = await verify(raw, signal);
      return g.request('POST', '/iserver/account/' + i.accountId + '/orders', {
        body: { orders: [payload(i, client)] },
        signal,
        guard,
      });
    },
    async reply(raw, id, confirmed, signal, guard) {
      PaperReplyIdSchema.parse(id);
      z.boolean().parse(confirmed);
      await verify(raw, signal);
      check(typeof guard === 'function', 'CONVERSION_CONFIRMATION', 403);
      return g.request('POST', '/iserver/reply/' + id, { body: { confirmed }, signal, guard });
    },
    async cancel(raw, id, signal, guard) {
      brokerId.parse(id);
      const i = await verify(raw, signal);
      check(typeof guard === 'function', 'CONVERSION_CONFIRMATION', 403);
      return g.request('DELETE', '/iserver/account/' + i.accountId + '/order/' + id, {
        signal,
        guard,
      });
    },
  };
}
