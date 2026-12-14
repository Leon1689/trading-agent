import { z } from 'zod';
import { lookupOptionContracts } from '../../application/src/option-contracts.ts';
import {
  OptionContractCandidateSchema,
  UnderlyingCandidateSchema,
} from '../../contracts/src/option-contracts.ts';
import type { OptionContractQuery } from '../../domain/src/option-contracts.ts';

const numericId = z
  .union([z.number(), z.string().regex(/^\d+$/)])
  .transform(Number)
  .pipe(z.number().int().positive().safe());
const nullableText = z
  .string()
  .nullish()
  .transform((value) => value ?? null);
const underlying = z
  .object({
    conid: numericId,
    symbol: z.string(),
    description: nullableText,
  })
  .passthrough();
const option = z
  .object({
    conid: numericId,
    symbol: z.string(),
    secType: z.literal('OPT'),
    maturityDate: z.string().regex(/^(?:\d{8}|\d{4}-\d{2}-\d{2})$/),
    right: z.enum(['C', 'P', 'CALL', 'PUT']),
    strike: z.union([z.number().positive().finite(), z.string().regex(/^\d+(?:\.\d+)?$/)]),
    multiplier: numericId.nullish(),
    currency: nullableText,
    tradingClass: nullableText,
  })
  .passthrough();

export interface LegacyOptionLookupGateway {
  search(symbol: string, signal?: AbortSignal): Promise<unknown>;
  options(
    input: OptionContractQuery & { underlyingConid: number; month: string },
    signal?: AbortSignal,
  ): Promise<unknown>;
}

/** Projects only validated public contract metadata; provider extras never reach the model. */
export function createOptionContractLookup(gateway: LegacyOptionLookupGateway, now: () => number) {
  return (input: OptionContractQuery, context: { signal?: AbortSignal; assertCurrent?(): void }) =>
    lookupOptionContracts(input, context, {
      now,
      async search(symbol, signal) {
        const rows = z
          .array(underlying)
          .max(100)
          .parse(await gateway.search(symbol, signal));
        return rows.map((row) =>
          UnderlyingCandidateSchema.parse({
            conid: row.conid,
            symbol: row.symbol,
            description: row.description,
          }),
        );
      },
      async options(query, signal) {
        const result = z
          .object({ contracts: z.array(option).max(2000) })
          .passthrough()
          .parse(await gateway.options(query, signal));
        return result.contracts.map((row) =>
          OptionContractCandidateSchema.parse({
            conid: row.conid,
            symbol: row.symbol,
            expiration: row.maturityDate.includes('-')
              ? row.maturityDate
              : `${row.maturityDate.slice(0, 4)}-${row.maturityDate.slice(4, 6)}-${row.maturityDate.slice(6, 8)}`,
            right: row.right === 'C' || row.right === 'CALL' ? 'CALL' : 'PUT',
            strike: String(row.strike),
            multiplier: row.multiplier ?? null,
            currency: row.currency,
            tradingClass: row.tradingClass,
          }),
        );
      },
    });
}
