import { accountRiskInput } from './account-risk-input.ts';
import { AccountComparisonInputSchema } from '../../../../../packages/contracts/src/account-comparison.ts';
import type { AccountComparisonInput } from '../../../../../packages/contracts/src/account-comparison.ts';
import { StatementMaterialSchema } from '../../../../../packages/contracts/src/statement-comparison.ts';
import type { StatementMaterial } from '../../../../../packages/contracts/src/statement-comparison.ts';
import { parseWireJson } from '../../../../../packages/contracts/src/wire-json.ts';
import { UiInputError } from '../../shared/input-error.ts';
import { consolidationInput } from './consolidation-input.ts';
import type { SnapshotChoice } from './consolidation-input.ts';

function fields(form: FormData, name: string): [string, string, string, string][] {
  const lines = String(form.get(name) ?? '').trim();
  if (!lines) return [];
  return lines.split(/\r?\n/).map((line) => {
    const row = line.split('|').map((item) => item.trim());
    const [first, second, third, fourth] = row;
    if (row.length !== 4 || !first || !second || !third || !fourth)
      throw new UiInputError('每行提供四个非空字段，以竖线分隔。');
    return [first, second, third, fourth];
  });
}
export function comparisonInput(
  form: FormData,
  current: Readonly<Record<string, string>>,
  available: readonly SnapshotChoice[],
): AccountComparisonInput {
  const accounts = consolidationInput(current, available, 1).accountIds;
  const baseCurrency = String(form.get('baseCurrency') ?? '').trim();
  const timeZone = String(form.get('timeZone') ?? '').trim();
  const fx = fields(form, 'fx').map(([from, rate, asOf, source]) => ({
    from,
    to: baseCurrency,
    rate,
    asOf,
    source,
  }));
  const identities = fields(form, 'identities').map(
    ([accountId, instrumentId, assetId, source]) => ({ accountId, instrumentId, assetId, source }),
  );
  let previousSnapshots: Record<string, string> | undefined;
  if (form.has('comparePrevious')) {
    previousSnapshots = Object.fromEntries(
      accounts.map((accountId, index) => [accountId, String(form.get('previous-' + index) ?? '')]),
    );
    if (
      accounts.some(
        (accountId) =>
          !previousSnapshots?.[accountId] || previousSnapshots[accountId] === current[accountId],
      )
    )
      throw new UiInputError('请为每个已选账户指定另一份较早的固定快照。');
    consolidationInput(previousSnapshots, available, 1);
  }
  const risk = accountRiskInput(form);
  const parsed = AccountComparisonInputSchema.safeParse({
    ...(risk ? { risk } : {}),
    baseCurrency,
    timeZone,
    fx,
    identities,
    ...(previousSnapshots ? { previousSnapshots } : {}),
  });
  if (!parsed.success || identities.some((row) => !accounts.includes(row.accountId)))
    throw new UiInputError(
      '请核对基准币种、时区、汇率方向和时点。资产映射必须属于已选账户且不能重复。',
    );
  return parsed.data;
}
export function statementInput(input: string): StatementMaterial {
  let value: unknown;
  try {
    value = parseWireJson(input);
  } catch {
    throw new UiInputError('请检查 JSON 格式和重复字段。');
  }
  const result = StatementMaterialSchema.safeParse(value);
  if (!result.success)
    throw new UiInputError(
      '请核对对账单字段 {path}。每期至少两个相同账户，金额和数量使用十进制字符串。',
      { path: result.error.issues[0]?.path.join('.') || 'current / previous' },
    );
  return result.data;
}
