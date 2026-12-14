import {
  validateOptionPrice,
  validateImpliedVolatility,
  validateOptionScenario,
  type OptionPriceInput,
  type PricingValidation,
} from '../../contracts/src/option-pricing.ts';
import {
  priceOptionDomain,
  impliedVolatilityDomain,
  optionScenarioDomain,
} from '../../domain/src/option-pricing.ts';
import type { OptionAssumptions, OptionPrice, IvResult } from '../../domain/src/option-pricing.ts';
import { QuantError } from '../../domain/src/quant-errors.ts';

function parsed<T>(result: PricingValidation<T>): T {
  if (!result.success) throw new QuantError(result.message);
  return result.data;
}
function assumptions(input: OptionPriceInput): OptionAssumptions {
  const {
    exerciseStyle: _exerciseStyle,
    discreteDividends: _discreteDividends,
    ...normalized
  } = input;
  if (normalized.model === 'BLACK_SCHOLES') {
    const { steps: _steps, ...base } = normalized;
    return base;
  }
  return normalized;
}
export function priceOption(input: unknown): OptionPrice {
  return priceOptionDomain(assumptions(parsed(validateOptionPrice(input))));
}
export function impliedVolatility(input: unknown): IvResult {
  const {
    exerciseStyle: _exerciseStyle,
    discreteDividends: _discreteDividends,
    volatility: _unusedVolatility,
    ...normalized
  } = parsed(validateImpliedVolatility(input));
  if (normalized.model === 'BLACK_SCHOLES') {
    const { steps: _steps, ...base } = normalized;
    return impliedVolatilityDomain(base);
  }
  return impliedVolatilityDomain(normalized);
}
export function optionScenario(input: unknown): ReturnType<typeof optionScenarioDomain> {
  const scenario = parsed(validateOptionScenario(input));
  return optionScenarioDomain({ ...scenario, option: assumptions(scenario.option) });
}
