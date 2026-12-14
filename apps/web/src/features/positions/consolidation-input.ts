import { UiInputError } from '../../shared/input-error.ts';
import { TASK_INPUT_SCHEMAS } from '../../../../../packages/contracts/src/trading-tasks.ts';

export interface SnapshotChoice {
  id: string;
  accountId?: string;
}

/** Only explicitly selected fixed snapshots enter the existing portfolio task. */
export function consolidationInput(
  selections: Readonly<Record<string, string>>,
  available: readonly SnapshotChoice[],
  minimum: 1 | 2 = 2,
): {
  accountIds: string[];
  includeNews: boolean;
  includeWheel: boolean;
  snapshots?: Record<string, string> | undefined;
  asOf?: string | undefined;
} {
  const entries = Object.entries(selections).filter(([, id]) => id.length > 0);
  if (minimum === 1 && (entries.length < 1 || entries.length > 20))
    throw new UiInputError('请为 1 至 20 个账户各选择一份固定快照。');
  if (entries.length < minimum || entries.length > 20)
    throw new UiInputError('请选择2至20个账户，每个账户指定一份固定快照。');
  const used = new Set<string>();
  for (const [accountId, id] of entries) {
    const matches = available.filter((item) => item.id === id);
    if (matches.length !== 1 || matches[0]?.accountId !== accountId || used.has(id))
      throw new UiInputError('快照不存在、重复或不属于所选账户，请重新选择。');
    used.add(id);
  }
  const parsed = TASK_INPUT_SCHEMAS.prepare_portfolio_brief.safeParse({
    accountIds: entries.map(([accountId]) => accountId),
    snapshots: Object.fromEntries(entries),
    includeNews: false,
  });
  if (!parsed.success)
    throw new UiInputError('所选账户或固定快照标识无效，请重新核对；不会补选其他数据。');
  return parsed.data;
}
