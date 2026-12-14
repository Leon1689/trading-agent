import { validateOptionStrategy } from '../../contracts/src/option-strategy.ts';
import { analyzeOptionStrategyDomain } from '../../domain/src/option-strategy.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
export function analyzeOptionStrategy(
  input: unknown,
): ReturnType<typeof analyzeOptionStrategyDomain> {
  const result = validateOptionStrategy(input);
  if (!result.success) throw new TradingError(result.code, result.message);
  return analyzeOptionStrategyDomain(result.data);
}
