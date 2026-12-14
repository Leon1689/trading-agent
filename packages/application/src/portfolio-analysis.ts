import { backtestPortfolioDomain } from '../../domain/src/portfolio-backtest.ts';
import {
  validatePortfolioRisk,
  validateRankOptions,
  validatePortfolioBacktest,
} from '../../contracts/src/portfolio-analysis.ts';
import { portfolioRiskDomain } from '../../domain/src/portfolio-risk.ts';
import { rankOptionsDomain } from '../../domain/src/option-screening.ts';
import { QuantError } from '../../domain/src/quant-errors.ts';
export function portfolioRisk(input: unknown): ReturnType<typeof portfolioRiskDomain> {
  const result = validatePortfolioRisk(input);
  if (!result.success) throw new QuantError(result.message);
  return portfolioRiskDomain(result.data);
}
export function rankOptions(input: unknown): ReturnType<typeof rankOptionsDomain> {
  const result = validateRankOptions(input);
  if (!result.success) throw new QuantError(result.message);
  return rankOptionsDomain(result.data);
}

export function backtestPortfolio(input: unknown): ReturnType<typeof backtestPortfolioDomain> {
  const result = validatePortfolioBacktest(input);
  if (!result.success) throw new QuantError(result.message);
  return backtestPortfolioDomain(result.data);
}
