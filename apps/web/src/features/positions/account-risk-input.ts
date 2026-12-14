import { AccountRiskInputSchema } from '../../../../../packages/contracts/src/account-risk.ts';
import type { AccountRiskInput } from '../../../../../packages/contracts/src/account-risk.ts';
import { UiInputError } from '../../shared/input-error.ts';

function lines(form: FormData, name: string, size: number): string[][] {
  const value = String(form.get(name) ?? '').trim();
  if (!value) return [];
  return value.split(/\r?\n/).map((line, index) => {
    const fields = line.split('|').map((item) => item.trim());
    if (fields.length !== size || fields.some((field) => !field))
      throw new UiInputError('第 {line} 行需要 {count} 个非空字段，以竖线分隔。', {
        line: index + 1,
        count: size,
      });
    return fields;
  });
}
export function accountRiskInput(form: FormData): AccountRiskInput | undefined {
  if (!form.has('includeRisk')) return undefined;
  const funds = new Map<string, AccountRiskInput['funds'][number]>();
  for (const row of lines(form, 'fundComponents', 6)) {
    const [assetId = '', underlyingId = '', label = '', weight = '', asOf = '', source = ''] = row;
    const fund = funds.get(assetId) ?? {
      assetId,
      basis: 'LONG_ONLY_EQUITY_NAV_WEIGHTS',
      source,
      asOf,
      components: [],
    };
    if (fund.source !== source || fund.asOf !== asOf)
      throw new UiInputError('同一 ETF 的成分必须使用同一来源和时点。');
    fund.components.push({ underlyingId, label, weight });
    funds.set(assetId, fund);
  }
  const options = lines(form, 'optionObservations', 8).map(
    ([assetId, underlyingId, underlyingSymbol, currency, price, unitDelta, asOf, source]) => ({
      assetId,
      underlyingId,
      underlyingSymbol,
      currency,
      price,
      source,
      asOf,
      unit: 'PER_UNDERLYING_UNIT',
      ...(unitDelta === 'SNAPSHOT' ? {} : { unitDelta }),
    }),
  );
  const targets = lines(form, 'targetWeights', 2).map(([underlyingId, weight]) => ({
    underlyingId,
    weight,
  }));
  const parsed = AccountRiskInputSchema.safeParse({
    maxGrossWeight: form.get('maxGrossWeight'),
    shockFraction: form.get('shockFraction'),
    funds: [...funds.values()],
    options,
    ...(targets.length ? { targets } : {}),
  });
  if (!parsed.success)
    throw new UiInputError(
      '请核对比例、价格、来源和唯一标识。若填写目标，权重合计须等于 1，且每项不高于上限。',
    );
  return parsed.data;
}
