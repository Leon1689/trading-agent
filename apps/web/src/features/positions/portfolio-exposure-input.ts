import { PortfolioExposureInputSchema } from '../../../../../packages/contracts/src/portfolio-exposure.ts';
import type { PortfolioExposureInput } from '../../../../../packages/contracts/src/portfolio-exposure.ts';
import { UiInputError } from '../../shared/input-error.ts';

/** Validate explicit material without supplying defaults or rewriting source content. */
export function portfolioExposureInput(source: string): PortfolioExposureInput {
  let input: unknown;
  try {
    input = JSON.parse(source);
  } catch {
    throw new UiInputError('请填写有效的JSON材料；不会采用示例或补齐缺项。');
  }
  const parsed = PortfolioExposureInputSchema.safeParse(input);
  if (!parsed.success)
    throw new UiInputError(
      '请按格式核对金额字符串、显式时区、唯一身份、映射与汇率；未知值使用null，不能省略字段。',
    );
  return parsed.data;
}
