/** Compatibility imports retained for existing integrations; calculations are typed pure domains. */
export { QuantError } from '../domain/src/quant-errors.ts';
export {
  priceOption,
  impliedVolatility,
  optionScenario,
} from '../application/src/option-pricing.ts';
export { analyzeWheel } from '../application/src/wheel-analysis.ts';
export {
  portfolioRisk,
  rankOptions,
  backtestPortfolio,
} from '../application/src/portfolio-analysis.ts';
