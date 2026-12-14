import { priceOption, impliedVolatility, optionScenario } from '../option-pricing.ts';
import { analyzeWheel } from '../wheel-analysis.ts';
import { portfolioRisk, backtestPortfolio, rankOptions } from '../portfolio-analysis.ts';
import { analyzeOptionStrategy } from '../option-strategy.ts';
import {
  technicalIndicators,
  planRebalance,
  comparePredictionMarkets,
} from '../research-analysis.ts';
import type { CompatibilityInput, CompatibilityRoutes } from '../../../domain/src/compatibility.ts';
import { resultObject } from './input.ts';
export interface CalculationCompatibilityPorts {
  id(): string;
  hash(input: unknown): string;
  news(input: CompatibilityInput): unknown;
}
export function calculationCompatibility(
  ports: CalculationCompatibilityPorts,
): CompatibilityRoutes {
  const calculation =
    (calculate: (input: CompatibilityInput) => unknown) => (input: CompatibilityInput) => ({
      ...resultObject(calculate(input)),
      inputAuthority: 'USER_SUPPLIED_SCENARIO',
      orderSubmissionEnabled: false,
      calculationId: ports.id(),
      calculationVersion: '3.0.0',
      inputHash: ports.hash(input),
    });
  return Object.freeze({
    'options.strategy': calculation(analyzeOptionStrategy),
    'quant.price': calculation(priceOption),
    'quant.iv': calculation(impliedVolatility),
    'quant.scenario': calculation(optionScenario),
    'wheel.analyze': calculation(analyzeWheel),
    'portfolio.risk': calculation(portfolioRisk),
    'portfolio.backtest': calculation(backtestPortfolio),
    'options.rank': calculation(rankOptions),
    'research.technicals': calculation(technicalIndicators),
    'research.events': calculation(ports.news),
    'portfolio.rebalancePlan': calculation(planRebalance),
    'predict.compare': calculation(comparePredictionMarkets),
  });
}
