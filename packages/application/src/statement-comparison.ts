import { includeAccountRisk } from './account-risk.ts';
import {
  StatementComparisonRequestSchema,
  StatementComparisonReportSchema,
} from '../../contracts/src/statement-comparison.ts';
import type { StatementMaterial } from '../../contracts/src/statement-comparison.ts';
import type { AccountComparisonReport } from '../../contracts/src/account-comparison.ts';
import { compareAccounts } from '../../domain/src/account-comparison.ts';
import type { TaskAccountSnapshot } from '../../domain/src/trading-task-ports.ts';
import { TradingError } from '../../domain/src/trading-error.ts';

// The person attests coverage for these documents only. No snapshot store, credential or broker port.
function declared(row: StatementMaterial['current'][number]): TaskAccountSnapshot {
  const {
    id,
    accountId,
    custodyAccountId,
    source,
    environment,
    asOf,
    receivedAt,
    positions,
    cash,
  } = row;
  return {
    id,
    accountId,
    source,
    environment,
    asOf,
    receivedAt,
    mode: 'STATEMENT',
    immutable: true,
    data: {
      accountId,
      custodyAccountId,
      positions,
      cash,
      coverage: { accountAtomic: true, positionsComplete: true, cashComplete: true },
    },
  };
}
export function compareStatements(input: unknown, now: number): AccountComparisonReport {
  const parsed = StatementComparisonRequestSchema.safeParse(input);
  if (!parsed.success)
    throw new TradingError('INVALID_INPUT', '请核对对账单的来源、时点、完整性和本次分析许可。');
  const { settings, current, previous } = parsed.data.material;
  const snapshots = current.map(declared);
  const result = compareAccounts(
    settings,
    snapshots,
    previous?.map(declared) ?? null,
    current.map((row) => row.accountId),
    now,
    new Map(),
    'STATEMENT',
  );
  return StatementComparisonReportSchema.parse(
    includeAccountRisk(result, snapshots, settings.risk),
  );
}
