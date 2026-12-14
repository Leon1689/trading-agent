import { explanations } from './protection-notices.ts';
import type { MessageKey } from './messages.ts';
const account = '请重新核对资金计划、账户授权和固定策略版本。';
const stale = '跟踪依据已变化，请重新核对资金计划。';
const plan = '资金计划快照缺失或已过期。';
export const fundingFailures: ReadonlyArray<[string, MessageKey]> = [
  ['TRACKING_BALANCE', '账户现金与计划不一致，请更新计划快照。'],
  ['TRACKING_READ', explanations.READ_CHANGED],
  ['TRACKING_READ_FAILED', explanations.READ_FAILED],
  ['TRACKING_READ_PENDING', explanations.READ_PENDING],
  ['TRACKING_READ_CHANGED', explanations.READ_CHANGED],
  ['TRACKING_CHANGED', stale],
  ['TRACKING_SOURCE_CHANGED', explanations.READ_CHANGED],
  ['TRACKING_RECORD', '跟踪记录校验失败，请保留原件并核对。'],
  ['TRACKING_COVERAGE', explanations.COVERAGE],
  ['TRACKING_HOLDINGS', explanations.HOLDINGS],
  ['TRACKING_ORDERS', explanations.OPEN_ORDERS],
  ['TRACKING_LIMIT', '净值或可用现金不足以覆盖计划和费用。'],
  ['TRACKING_CONFIRMATION', '跟踪确认卡已失效，请重新核对。'],
  ['TRACKING_SCOPE', account],
  ['TRACKING_UNAVAILABLE', account],
  ['TRACKING_PLAN_STALE', plan],
  ['TRACKING_PAUSED', '已暂停或更改跟踪，请复核计划及订单。'],
  ['TRACKING_NOT_ACTIVE', stale],
  ['TRACKING_REPLACEMENT', '请从最新资金计划重新生成草稿。'],
];
export const fundingNotices = new Map<string, MessageKey>([
  ...Object.entries(explanations),
  ...fundingFailures,
  ['PLAN_STALE', plan],
  ['ACCESS', account],
  ['PAUSE_LINE', explanations.NAV_FLOOR],
  ['BUFFER', explanations.BUFFER],
  ['PLAN_PAUSED', '资金计划已暂停，更新快照后请在持仓简报单独恢复。'],
]);
