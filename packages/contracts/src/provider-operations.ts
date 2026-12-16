import { z } from 'zod';
/** Compatibility operations inside the read adapter, never a model-visible tool registry. */
export const ReadProviderOperationSchema = z.enum([
  'market.quote',
  'market.overview',
  'market.history',
  'market.news',
  'market.profile',
  'market.financials',
  'market.filings',
  'market.companyBrief',
  'market.disclosures',
  'market.policy',
  'market.alphaOptions',
  'market.taifexOptions',
  'market.twseStocks',
  'market.twseIndex',
  'market.parCurve',
  'market.analysts',
  'market.screen',
  'market.earnings',
  'market.options',
  'broker.accounts',
  'broker.snapshot',
  'predict.markets',
  'predict.detail',
  'predict.orderbook',
]);
export type ReadProviderOperation = z.infer<typeof ReadProviderOperationSchema>;
