import { includeAccountRisk } from '../account-risk.ts';
import type { TradingTaskInput } from '../../../contracts/src/trading-tasks.ts';
import { SnapshotSecuritySchema } from '../../../contracts/src/account-comparison.ts';
import { PortfolioSnapshotDataSchema } from '../../../contracts/src/portfolio-snapshot.ts';
import { compareAccounts } from '../../../domain/src/account-comparison.ts';
import { keyOf } from '../../../domain/src/value-account.ts';
import type { AssetComparison, SecurityReference } from '../../../domain/src/asset-valuation.ts';
import type { TaskAccountSnapshot } from '../../../domain/src/trading-task-ports.ts';
import type { TaskAccountReader } from './account-reader.ts';
import { missing, requireScope, safeDocument, TradingTaskError } from './common.ts';
import type { TaskState } from './common.ts';

type Brief = TradingTaskInput<'prepare_portfolio_brief'>;
export function checkComparisonSelection(input: Brief, state: TaskState): void {
  const settings = input.comparison;
  if (!settings) return;
  requireScope(state, 'compute');
  const { accountIds, snapshots } = input;
  const seen = new Set<string>();
  const invalid = (): never => {
    throw new TradingTaskError(
      'COMPARISON_SELECTION',
      '请为每个账户、每个时点选择不同的固定快照，并核对账户范围。',
    );
  };
  if (
    !snapshots ||
    new Set(accountIds).size !== accountIds.length ||
    settings.identities.some((item) => !accountIds.includes(item.accountId))
  )
    return invalid();
  for (const map of [snapshots, settings.previousSnapshots]) {
    if (!map) continue;
    if (Object.keys(map).length !== accountIds.length) invalid();
    for (const id of accountIds) {
      const selected = map[id];
      if (
        !Object.hasOwn(map, id) ||
        !selected ||
        id !== id.trim() ||
        selected !== selected.trim() ||
        seen.has(selected)
      )
        return invalid();
      seen.add(selected);
    }
  }
}

export async function prepareComparison(
  input: Brief,
  state: TaskState,
  reader: Pick<TaskAccountReader, 'snapshot'>,
  current: TaskAccountSnapshot[],
  now: () => number,
): Promise<AssetComparison | undefined> {
  const settings = input.comparison;
  if (!settings) return undefined;
  const previous: TaskAccountSnapshot[] | null = settings.previousSnapshots ? [] : null;
  if (previous && settings.previousSnapshots) {
    for (const accountId of input.accountIds) {
      const value = await reader.snapshot(accountId, settings.previousSnapshots[accountId], state);
      if (value) previous.push(value);
    }
  }
  const references = new Map<string, SecurityReference | null>();
  for (const snapshot of [...current, ...(previous ?? [])]) {
    const result = PortfolioSnapshotDataSchema.safeParse(safeDocument(snapshot.data));
    if (!result.success)
      throw new TradingTaskError(
        'PORTFOLIO_SNAPSHOT_INVALID',
        '对照快照中的持仓或现金格式不正确。',
        502,
      );
    for (const row of result.data.positions) {
      if (row.securityIdentity === undefined) continue;
      const parsed = SnapshotSecuritySchema.safeParse(row.securityIdentity);
      references.set(keyOf(snapshot.id, row.instrumentId), parsed.success ? parsed.data : null);
    }
  }
  const result = includeAccountRisk(
    compareAccounts(settings, current, previous, input.accountIds, now(), references),
    current,
    settings.risk,
  );
  if (result.risk && !result.risk.complete)
    missing(
      state,
      'comparison.risk',
      '持仓或穿透依据不足。请核对当前时点、底层成分和目标，暂不计算整体集中度或调仓差额。',
    );
  for (const item of result.fx)
    state.sources.push({
      label: 'FX ' + item.from + ' → ' + item.to,
      source: item.source,
      asOf: item.asOf,
    });
  for (const issue of result.issues)
    missing(
      state,
      'comparison.' + issue,
      '请核对账户范围、资产标识、快照时点和换算依据。缺项不计为零。',
    );
  return result;
}
