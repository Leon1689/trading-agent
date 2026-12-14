import {
  OptionMetadataRowSchema,
  SupplierDecimalSchema,
  SupplierMetricInputSchema,
  SupplierOptionMetricsSchema,
} from '../../contracts/src/option-metrics.ts';
import type { SupplierOptionMetrics } from '../../contracts/src/option-metrics.ts';
import { reject } from './provider-values.ts';

import { sameCandidateDecimal } from '../../domain/src/option-candidate-screen.ts';
import type { OptionMetadataPage } from './option-contract-pages.ts';
import { z } from 'zod';
import {
  SourceContractTermsSchema,
  SourceDeliverableSchema,
  optionMetricMeanings,
} from '../../contracts/src/option-reporting.ts';
import type { ReportedOptionTerms } from '../../contracts/src/option-reporting.ts';

function terms(value: unknown, receivedAt: string, underlying: string): ReportedOptionTerms | null {
  const parsed = SourceContractTermsSchema.safeParse(value);
  if (!parsed.success) return null;
  const v = parsed.data;
  const delivery = z.array(SourceDeliverableSchema).min(1).max(32).safeParse(v.deliverables);
  const rows = delivery.success ? delivery.data : null;
  const equity =
    rows &&
    new Set(rows.map((x) => x.symbol)).size === rows.length &&
    (!v.underlying_asset_id ||
      rows.every(
        (x) => x.symbol !== underlying || !x.asset_id || x.asset_id === v.underlying_asset_id,
      ))
      ? rows
      : null;
  return {
    id: v.id ?? null,
    source: 'alpaca_contract_metadata',
    derivation: 'SUPPLIER_REPORTED',
    multiplier: v.multiplier ?? null,
    size: v.size ?? null,
    status: v.status ?? null,
    style: v.style ?? null,
    tradable: v.tradable ?? null,
    reportedAt: null,
    receivedAt,
    approvedForExecution: false,
    delivery:
      v.deliverables == null
        ? 'NOT_RETURNED'
        : equity
          ? 'REPORTED_EQUITY'
          : 'UNSUPPORTED_OR_CONFLICTING',
    deliverables: equity,
  };
}

export function supplierOptionMetrics(input: {
  contract: string;
  underlying: string;
  expiration: string | null;
  right: string | null;
  strike: string | null;
  snapshot: unknown;
  quoteAsOf: string | null;
  tradeAsOf: string | null;
  receivedAt: string;
  feed: 'opra' | 'indicative';
  metadata: OptionMetadataPage;
  reportedFeed: 'indicative' | 'opra' | null;
  quoteNativeTime: string | null;
  tradeNativeTime: string | null;
}): SupplierOptionMetrics {
  const snapshot = SupplierMetricInputSchema.parse(input.snapshot);
  const scalar = (value: string | number | null | undefined): string | null => {
    if (value === null || value === undefined) return null;
    const result = SupplierDecimalSchema.safeParse(String(value));
    if (!result.success) reject('UPSTREAM_SCHEMA', 'Invalid supplier option metric', 502);
    return result.data;
  };
  // Match identity before consuming OI. Duplicate or conflicting metadata is never guessed.
  const { metadata } = input;
  const entry = metadata.rows.get(input.contract);
  const check =
    entry && !entry.ambiguous && metadata.status === 'COMPLETE'
      ? OptionMetadataRowSchema.safeParse(entry.row)
      : null;
  const row = check?.success ? check.data : null;
  const exact =
    !!row &&
    row.symbol === input.contract &&
    row.underlying_symbol === input.underlying &&
    (!row.root_symbol || row.root_symbol === input.underlying) &&
    row.expiration_date === input.expiration &&
    row.type.toUpperCase() === input.right &&
    input.strike !== null &&
    sameCandidateDecimal(row.strike_price, input.strike);
  const failure =
    metadata.failure ??
    (!entry
      ? 'CONTRACT_METADATA_NOT_RETURNED'
      : entry.ambiguous
        ? 'AMBIGUOUS_CONTRACT_METADATA'
        : !exact
          ? 'CONTRACT_METADATA_MISMATCH'
          : null);
  const reported = exact && entry ? terms(entry.row, entry.receivedAt, input.underlying) : null;
  const missingReason = failure ?? 'OPEN_INTEREST_NOT_RETURNED';
  const report = {
    source: 'alpaca',
    contract: input.contract,
    underlying: input.underlying,
    expiry: input.expiration,
    side: input.right,
    strike: input.strike,
    feedRequested: input.feed,
    feedReported: input.reportedFeed,
    subscriptionVerified: false,
    executionAuthorized: false,
    quoteNativeTime: input.quoteNativeTime,
    tradeNativeTime: input.tradeNativeTime,
    pages: metadata.pages,
    sourceRows: metadata.sourceRows,
    matchPage: exact && entry ? entry.page : null,
    status: metadata.status,
    reason: reported ? null : (failure ?? 'CONTRACT_TERMS_UNVERIFIED'),
    terms: reported,
  };
  const result = SupplierOptionMetricsSchema.safeParse({
    schemaVersion: 1,
    reporting: report,
    meanings: optionMetricMeanings,
    source: 'alpaca',
    derivation: 'SUPPLIER_REPORTED',
    feed: input.feed,
    receivedAt: input.receivedAt,
    quoteAsOf: input.quoteAsOf,
    tradeAsOf: input.tradeAsOf,
    greeksAsOf: null,
    ivAsOf: null,
    ivUnit: 'PROVIDER_NATIVE_UNVERIFIED',
    greekUnits: 'PROVIDER_NATIVE_UNVERIFIED',
    impliedVolatility: scalar(snapshot.impliedVolatility),
    greeks: Object.fromEntries(
      (['delta', 'gamma', 'theta', 'vega', 'rho'] as const).map((name) => [
        name,
        scalar(snapshot.greeks?.[name]),
      ]),
    ),
    openInterest: {
      value: exact ? (row.open_interest ?? null) : null,
      dataDate: exact ? (row.open_interest_date ?? null) : null,
      receivedAt: exact && entry ? entry.receivedAt : null,
      unit: 'CONTRACTS',
      source: exact ? 'alpaca_contract_metadata' : 'UNAVAILABLE',
      reason:
        exact && row.open_interest !== null && row.open_interest !== undefined
          ? null
          : missingReason,
    },
  });
  if (!result.success) reject('UPSTREAM_SCHEMA', 'Invalid supplier option metrics', 502);
  return result.data;
}
