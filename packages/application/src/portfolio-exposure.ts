import {
  PortfolioExposureInputSchema,
  PortfolioExposureReportSchema,
} from '../../contracts/src/portfolio-exposure.ts';
import type { PortfolioExposureReport } from '../../contracts/src/portfolio-exposure.ts';
import { portfolioExposureDomain } from '../../domain/src/portfolio-exposure.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
export function analyzePortfolioExposure(input: unknown, now: number): PortfolioExposureReport {
  const value = PortfolioExposureInputSchema.parse(input);
  if (Date.parse(value.valuationAt) > now)
    throw new TradingError('EXPOSURE_FUTURE', '核对时点不能在未来。', 400);
  try {
    return PortfolioExposureReportSchema.parse(portfolioExposureDomain(value));
  } catch {
    throw new TradingError(
      'EXPOSURE_INPUT_CONFLICT',
      '请核对来源持仓唯一性、资产映射和明确方向的汇率及ETF权重。',
      400,
    );
  }
}
