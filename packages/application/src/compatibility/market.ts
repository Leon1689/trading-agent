import type { CompatibilityInput, CompatibilityRoutes } from '../../../domain/src/compatibility.ts';
export interface MarketCompatibilityPorts {
  request(operation: string, input: CompatibilityInput, options: { signal?: AbortSignal }): unknown;
}
export function marketCompatibility(port: MarketCompatibilityPorts): CompatibilityRoutes {
  const query =
    (operation: string) => async (input: CompatibilityInput, context: { signal?: AbortSignal }) => {
      const result = await port.request(operation, input, { signal: context.signal });
      context.signal?.throwIfAborted();
      return result;
    };
  return Object.freeze({
    'market.quote': query('market.quote'),
    'market.profile': query('market.profile'),
    'market.financials': query('market.financials'),
    'market.analysts': query('market.analysts'),
    'market.news': query('market.news'),
    'market.history': query('market.history'),
    'market.screen': query('market.screen'),
    'market.earnings': query('market.earnings'),
    'market.options': query('market.options'),
    'predict.markets': query('predict.markets'),
    'predict.detail': query('predict.detail'),
    'predict.orderbook': query('predict.orderbook'),
  });
}
