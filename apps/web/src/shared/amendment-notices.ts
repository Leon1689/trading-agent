import type { MessageKey } from './messages.ts';
import type {
  AmendmentState,
  AmendmentAction,
} from '../../../../packages/contracts/src/amendment-state.ts';
import type { AmendmentStatus } from '../../../../packages/contracts/src/paper-amendment.ts';

export const amendmentActions: Record<AmendmentAction, MessageKey> = {
  MODIFY: '核对改单',
  ACCEPT: '核对接受本次改单警告',
  DECLINE: '核对拒绝本次改单警告',
};
export const amendmentLabels: Record<AmendmentState['stage'], MessageKey> = {
  SUBMITTING: '改价请求发送中，请勿重发。',
  AWAITING_REPLY: '改价有待处理的券商警告。',
  ACKNOWLEDGED: '券商已接收改价请求，仍需读回限价。',
  UNKNOWN: '改价结果未知，请查询原订单，不要重发。',
  OBSERVED: '已在原订单读回新限价。',
  CLOSED: '原单已结束，未核实新限价。',
  ABORTED: '发出前条件已变化，本次改价未发送。',
  REJECTED: '改价请求被拒绝。请核对原订单。',
  DECLINED: '已拒绝改价警告，原订单仍需单独核对。',
};
export const amendmentIssues: Record<NonNullable<AmendmentStatus['issue']>, MessageKey> = {
  DISABLED: '此账户未单独启用原单改价，请核对模拟执行配置。',
  UNSUPPORTED: '此订单暂不支持直接改价。',
  LINKED: '请按原资金计划或替代计划处理此订单。',
  READ_REQUIRED: '请先只读查询原单，核实仍在工作且没有成交。',
  BUSY: '有待处理的确认或请求，请先核对最新状态。',
  UNCERTAIN: '尚未读回新限价，保留原单占用，禁止重复提交。',
  CLOSED: '原单已结束，不能再改价。',
  EXPIRED: '改价核对已过期，请查单或单独核对拒绝警告。',
};
const changed = '改价数据已变化，刷新原单后重新核对。';
export const amendmentFailures: ReadonlyArray<[string, MessageKey]> = [
  ['AMENDMENT_SCOPE', changed],
  ['AMENDMENT_CHANGED', changed],
  ['AMENDMENT_CLOCK', changed],
  ['AMENDMENT_EXPIRED', amendmentIssues.EXPIRED],
  ['AMENDMENT_DISABLED', amendmentIssues.DISABLED],
  ['AMENDMENT_PENDING', amendmentIssues.BUSY],
  ['AMENDMENT_TERMS', '请检查限价，只支持买入调低或卖出调高，最多四位小数。'],
  ['AMENDMENT_OBSERVATION', '无法核实同一订单的限价、数量或状态，禁止改价。'],
  ['AMENDMENT_UNPROVEN', amendmentIssues.UNCERTAIN],
  ['AMENDMENT_CONFIRMATION', changed],
  ['AMENDMENT_FEES', '改价费用不明确或超出预留。'],
  ['AMENDMENT_POSITION', '持仓不足或开平仓方向不符。'],
  ['AMENDMENT_RECORD', '改价记录不一致，保留原件并核对。'],
  ['AMENDMENT_BUDGET', '账户预算或暂停规则阻止本次改价。'],
  ['AMENDMENT_LINKED', amendmentIssues.LINKED],
];
