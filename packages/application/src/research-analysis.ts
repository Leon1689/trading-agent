import { classifyNewsDomain } from '../../domain/src/news-classification.ts';
import type { NewsDigest } from '../../domain/src/news-classification.ts';
import { comparePredictionMarketsDomain } from '../../domain/src/prediction-comparison.ts';
import {
  validateTechnical,
  validateRebalance,
  validateNews,
  validatePredictionComparison,
} from '../../contracts/src/research-analysis.ts';
import { technicalIndicatorsDomain } from '../../domain/src/technical-indicators.ts';
import { planRebalanceDomain } from '../../domain/src/rebalance.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { RebalanceReportSchema } from '../../contracts/src/rebalance-report.ts';
export function technicalIndicators(input: unknown): ReturnType<typeof technicalIndicatorsDomain> {
  const result = validateTechnical(input);
  if (!result.success) throw new TradingError(result.code, result.message);
  return technicalIndicatorsDomain(result.data);
}
export function planRebalance(input: unknown): ReturnType<typeof RebalanceReportSchema.parse> {
  const result = validateRebalance(input);
  if (!result.success) throw new TradingError(result.code, result.message);
  const report = RebalanceReportSchema.safeParse(planRebalanceDomain(result.data));
  if (!report.success)
    throw new TradingError('INVALID_REPORT', '再平衡金额与数量无法核对，未返回计划。');
  return report.data;
}

export function classifyNewsWithDigest(
  input: unknown,
  digest: NewsDigest,
): ReturnType<typeof classifyNewsDomain> {
  const result = validateNews(input);
  if (!result.success) throw new TradingError(result.code, result.message);
  return classifyNewsDomain(result.data, digest);
}
export function comparePredictionMarkets(
  input: unknown,
): ReturnType<typeof comparePredictionMarketsDomain> {
  const result = validatePredictionComparison(input);
  if (!result.success) throw new TradingError(result.code, result.message);
  return comparePredictionMarketsDomain(result.data);
}
