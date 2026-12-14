import { parseWireJson } from '../../../../../packages/contracts/src/wire-json.ts';
import { HoldingsContributionInputSchema } from '../../../../../packages/contracts/src/holdings-contribution.ts';
import type { HoldingsContributionInput } from '../../../../../packages/contracts/src/holdings-contribution.ts';
import { UiInputError } from '../../shared/input-error.ts';

/** Parse only user-supplied material; source content and signed minor units remain unchanged. */
export function holdingsContributionInput(source: string): HoldingsContributionInput {
  let value: unknown;
  try {
    value = parseWireJson(source);
  } catch {
    throw new UiInputError('收益贡献材料不是有效JSON，请核对格式后重试。');
  }
  const parsed = HoldingsContributionInputSchema.safeParse(value);
  if (!parsed.success)
    throw new UiInputError(
      '请核对收益材料的账户、快照、来源、时区、期间、唯一合约和分币种整数分金额；未知值须明确为null。',
    );
  return parsed.data;
}
