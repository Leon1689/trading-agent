import { WheelBriefSchema } from '../../contracts/src/wheel-brief.ts';
import type { WheelBrief } from '../../contracts/src/wheel-brief.ts';
import { WheelDeltaObservationSchema } from '../../contracts/src/wheel-delta.ts';
import type { WheelDeltaScenario } from '../../contracts/src/wheel-delta.ts';
import { buildWheelBrief } from '../../domain/src/wheel-brief.ts';
import { indexWheelDelta } from '../../domain/src/wheel-delta.ts';
import type { ObservedDelta } from '../../domain/src/wheel-delta.ts';
import type {
  TaskAccountSnapshot,
  TaskLedgerSnapshot,
} from '../../domain/src/trading-task-ports.ts';
import { addBriefCollateral } from './wheel-brief-collateral.ts';
import { records, missing } from './tasks/common.ts';
import type { TaskState } from './tasks/common.ts';

/** One account calculation for the holdings view, the three Wheel tasks and saved turn results. */
export function accountWheelBrief(
  snapshot: TaskAccountSnapshot,
  ledger: TaskLedgerSnapshot | null,
  now: number,
  state: TaskState,
  selected?: { symbol: string; scenario?: WheelDeltaScenario },
): WheelBrief {
  const observations = new Map<string, ObservedDelta>();
  for (const row of records(snapshot.data.positions)) {
    if (!row.deltaObservation) continue;
    const result = WheelDeltaObservationSchema.safeParse(row.deltaObservation);
    if (result.success && result.data.instrumentId === row.instrumentId)
      observations.set(result.data.instrumentId, result.data);
  }
  const project = indexWheelDelta(snapshot, now, observations);
  const report = buildWheelBrief(snapshot, ledger);
  if (selected) {
    report.holdings = report.holdings.filter((row) => row.symbol === selected.symbol);
    report.shortOptions = report.shortOptions.filter(
      (row) => row.underlyingSymbol === selected.symbol,
    );
    if (!report.holdings.length)
      missing(state, 'wheel.holdings', '此固定快照和已绑定账本中没有能核对的对应标的。');
  }
  const brief = addBriefCollateral(report, snapshot, now);
  const scenario = selected?.scenario;
  let matched = false;
  for (const row of brief.holdings) {
    const { symbol, currency } = row;
    row.delta = { ...project(symbol, currency), basis: 'SNAPSHOT' };
    if (row.delta.netDelta === null)
      missing(
        state,
        `wheel.delta:${snapshot.accountId}:${symbol}:${currency}`,
        '固定快照无法核验全部股票和期权 Delta，未按零汇总。',
      );
    if (scenario?.currency === currency) {
      matched = true;
      row.deltaScenario = { ...project(symbol, currency, scenario), basis: 'SCENARIO' };
      if (row.deltaScenario.netDelta === null)
        missing(
          state,
          'wheel.deltaScenario',
          '请核对所选快照、合约、方向和每份 Delta，须包含该币种的全部持仓合约。',
        );
    }
  }
  if (scenario && !matched)
    missing(state, 'wheel.deltaScenario', '情景币种与固定快照中的持仓不匹配，未合计。');
  return WheelBriefSchema.parse(brief);
}
