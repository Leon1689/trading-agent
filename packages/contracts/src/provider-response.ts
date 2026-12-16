import { matchesCompanyFiling } from './company-brief.ts';
import {
  EventReadSchema,
  matchesEvent,
  PolicyLookupSchema,
  DisclosureLookupSchema,
} from './public-events.ts';
import { matchesOptionPage } from './option-source-response.ts';
import { matchesAlpha } from './alpha-options.ts';
import { matchesTaifex } from './taifex-options.ts';
import { matchesDailyResponse } from './daily-market.ts';
import { BrokerChecksSchema } from './broker-probe.ts';
import { SecPacketSchema, SecLookupSchema } from './filings.ts';
import { z } from 'zod';
import { brokerAccountListSchema, brokerSnapshotEnvelopeSchema } from './accounts.ts';
import { AccountSessionEvidenceSchema } from './account-activity.ts';
import { MarketOverviewSchema } from './market-overview.ts';
import { PredictionBookViewSchema } from './prediction-depth.ts';
import type { ReadProviderOperation } from './provider-operations.ts';

import { PredictionSettlementSchema } from './prediction-rules.ts';
const instant = z.iso.datetime({ offset: true });
const sourceRow = z.record(z.string(), z.json());
const page = z.array(sourceRow).max(5000);
const result = z.strictObject({
  source: z.enum([
    'fmp',
    'sec',
    'federalreserve',
    'alphavantage',
    'taifex',
    'twse',
    'treasury',
    'alpaca',
    'kalshi',
    'polymarket',
    'ibkr',
    'webull',
    'rockflow',
    'moomoo',
    'configured_brokers',
  ]),
  asOf: instant.nullable(),
  receivedAt: instant,
  mode: z.enum(['live', 'delay_unverified', 'delayed']),
  missing: z.array(z.string().min(1).max(1000)),
  complete: z.boolean().optional(),
  checks: BrokerChecksSchema.optional(),
  accessMode: z.literal('READ_ONLY').optional(),
  environment: z.enum(['PAPER', 'LIVE', 'UNKNOWN']).optional(),
  documentation: z.url({ protocol: /^https$/ }).optional(),
  nextCursor: z
    .string()
    .regex(/^[\w+=/.:~-]{1,2000}$/)
    .nullable()
    .optional(),
  feed: z.enum(['opra', 'indicative']).optional(),
  priceBasis: z.literal('split_and_dividend_adjusted_eod').nullish(),
  priceUnit: z.literal('USD_per_1_USD_binary_payout').optional(),
  quantityUnit: z.literal('CONTRACTS').optional(),
  data: z.unknown(),
});
/** Transport data may preserve opaque source columns. Only the named, typed fields drive business decisions. */
export function matchesProviderResponse(
  operation: ReadProviderOperation,
  input: Record<string, unknown>,
  response: unknown,
): boolean {
  const parsed = result.safeParse(response);
  if (!parsed.success) return false;
  const value = parsed.data;
  if (value.checks && operation !== 'broker.accounts') return false;
  if (
    value.environment !== undefined &&
    (operation !== 'broker.snapshot' || value.source !== 'ibkr' || value.mode !== 'live')
  )
    return false;
  if (operation.startsWith('broker.')) {
    if (
      value.accessMode !== 'READ_ONLY' ||
      !['ibkr', 'moomoo', 'webull', 'rockflow', 'configured_brokers'].includes(value.source)
    )
      return false;
    if (operation === 'broker.accounts') {
      const accounts = brokerAccountListSchema.safeParse(response);
      return (
        accounts.success &&
        new Set(accounts.data.data.map((row) => row.accountId)).size === accounts.data.data.length
      );
    }
    const snapshot = brokerSnapshotEnvelopeSchema.safeParse(response);
    if (!snapshot.success || snapshot.data.data.accountId !== input.accountId) return false;
    const session = snapshot.data.data.brokerSession;
    if (session == null) return value.environment === undefined || value.environment === 'UNKNOWN';
    const evidence = AccountSessionEvidenceSchema.safeParse(session);
    if (
      value.source !== 'ibkr' ||
      !evidence.success ||
      evidence.data.accountId !== input.accountId ||
      Date.parse(evidence.data.observedAt) > Date.parse(value.receivedAt)
    )
      return false;
    return (
      value.environment ===
      (evidence.data.selected ? (evidence.data.isPaper ? 'PAPER' : 'LIVE') : 'UNKNOWN')
    );
  }
  if (operation.startsWith('predict.')) {
    if (value.source !== input.platform || !value.priceUnit) return false;
    if (operation === 'predict.orderbook') {
      const book = PredictionBookViewSchema.safeParse(value.data);
      return (
        book.success &&
        book.data.marketId === input.id &&
        book.data.outcomeIndex === input.outcomeIndex &&
        value.quantityUnit === 'CONTRACTS' &&
        value.accessMode === 'READ_ONLY'
      );
    }
    const markets = page.safeParse(value.data);
    if (markets.success)
      for (const market of markets.data) {
        if (market.settlement === undefined && input.includeSettlement !== true) continue;
        const terms = PredictionSettlementSchema.safeParse(market.settlement);
        if (
          !terms.success ||
          terms.data.platform !== market.platform ||
          terms.data.id !== market.id
        )
          return false;
        if (terms.data.platform === 'kalshi' && terms.data.eventId !== market.eventId) return false;
      }
    return (
      markets.success &&
      markets.data.every(
        (row) => row.platform === input.platform && typeof row.id === 'string' && row.id.length > 0,
      ) &&
      (operation !== 'predict.detail' ||
        (markets.data.length === 1 && markets.data[0]?.id === input.id))
    );
  }
  if (operation === 'market.alphaOptions') return matchesAlpha(input, value);
  if (value.source === 'alphavantage') return false;
  if (operation === 'market.taifexOptions') return matchesTaifex(input, value);
  if (['market.twseStocks', 'market.twseIndex', 'market.parCurve'].includes(operation))
    return matchesDailyResponse(operation, input, value);
  if (operation === 'market.policy' || operation === 'market.disclosures') {
    const q = (
      operation === 'market.policy' ? PolicyLookupSchema : DisclosureLookupSchema
    ).safeParse(input);
    const packet = EventReadSchema.safeParse(value);
    return (
      q.success &&
      packet.success &&
      packet.data.data.excluded === undefined &&
      matchesEvent(packet.data, q.data)
    );
  }
  if (operation === 'market.filings' || operation === 'market.companyBrief') {
    const check = SecPacketSchema.safeParse(value.data);
    const lookup = SecLookupSchema.safeParse(
      operation === 'market.companyBrief' &&
        check.success &&
        matchesCompanyFiling(input, check.data)
        ? check.data.requested
        : operation === 'market.filings'
          ? input
          : null,
    );
    if (
      !check.success ||
      !lookup.success ||
      value.source !== 'sec' ||
      value.mode !== 'live' ||
      JSON.stringify(check.data.requested) !== JSON.stringify(lookup.data)
    )
      return false;
    const packet = check.data;
    const selected = packet.candidates.find((v) => v.accession === packet.selected);
    return (
      value.asOf === (selected?.acceptedAt ?? null) &&
      Date.parse(value.receivedAt) >=
        Date.parse(packet.factsReceivedAt ?? packet.indexReceivedAt) &&
      value.complete === (!!selected && packet.facts.every((x) => x.status === 'AVAILABLE'))
    );
  }
  if (operation === 'market.options') return matchesOptionPage(input, value);
  if (value.source !== 'fmp') return false;
  if (operation === 'market.overview') return MarketOverviewSchema.safeParse(value.data).success;
  return (
    page.safeParse(value.data).success &&
    (operation === 'market.history' ? !!value.priceBasis : value.priceBasis == null)
  );
}
