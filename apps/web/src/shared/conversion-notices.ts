import type { MessageKey } from './messages.ts';
import type {
  ConversionAction,
  ConversionStage,
  ConversionStatus,
} from '../../../../packages/contracts/src/paper-conversion.ts';
export const conversionActions: Record<ConversionAction, MessageKey> = {
  CONVERT: '核对模拟换汇',
  ACCEPT: '核对接受换汇警告',
  DECLINE: '核对拒绝换汇警告',
  CANCEL: '核对撤销换汇委托',
};
export const conversionLabels: Record<ConversionStage, MessageKey> = {
  SUBMITTING: '换汇请求处理中，请勿重发。',
  UNKNOWN: '换汇结果未知，请查询原单。',
  AWAITING_REPLY: '换汇等待警告答复。',
  ACKNOWLEDGED: '已接收换汇，仍需查回成交情况。',
  WORKING: '换汇委托仍在工作。',
  PARTIAL: '换汇部分成交。',
  CANCEL_PENDING: '等待核实换汇撤单。',
  CANCELLED: '换汇委托已撤销。',
  FILLED: '换汇订单已成交，资金结算未核实。',
  EXPIRED: '换汇委托已到期。',
  DECLINED: '已拒绝换汇警告。',
  REJECTED: '换汇请求被拒绝。',
  ABORTED: '已在发出前停止本次换汇。',
};
export const conversionIssues: Record<NonNullable<ConversionStatus['issue']>, MessageKey> = {
  DISABLED: '本账户未同时启用换汇和同一网关的独立只读权限。',
  BUSY: '请先核对未决订单和正在处理的审批。',
  UNCERTAIN: '本次换汇尚未结束，请查回原单，禁止重发。',
  WARNING: '逐条核对券商警告。每条只处理一次。',
  EXPIRED: '已超过警告确认期限，仍可核对拒绝或查询。',
  ALLOCATED: '账户有共享交易额度或策略资金安排，无法排除资金重叠，暂停换汇。',
  LIMIT: '超出滚动 24 小时换汇额度，费用预留也计入。',
  CLOCK: '本机时间早于已保存的换汇记录。',
  CONNECTION_CHANGED: '网关已变更，请恢复原连接后核对。',
};
export const conversionFailures: ReadonlyArray<[string, MessageKey]> = [
  ['CONVERSION_CHANGED', '换汇依据已变化，请刷新状态后重新预览。'],
  ['CONVERSION_CONFIRMATION', '换汇核对已过期，请重新预览。'],
  ['CONVERSION_AMOUNT', '换汇金额应为正数，最多两位小数，且预计到账不能小于一个最小显示单位。'],
  ['CONVERSION_PAIR', '请选择此账户获准的直接币种对，合约编号必须唯一。'],
  ['CONVERSION_SCOPE', '请核对模拟账户、行情、交易、计算和持仓读取权限。'],
  ['CONVERSION_ACCOUNT', '账户、余额来源或美元基准币种不符。'],
  ['CONVERSION_HOLDINGS', '只支持能完整核对的美元股票多头或空仓。'],
  ['CONVERSION_BOOK', '订单列表缺失、不完整或账户不一致。'],
  ['CONVERSION_QUOTE', '未取得实时双边换汇报价，不能预览。'],
  ['CONVERSION_FEE', '佣金不明确或超过换汇费用预留。'],
  ['CONVERSION_CASH', '扣除保留现金及费用后，已结算现金、现金余额或可用资金不足。'],
  ['CONVERSION_STALE', '行情或账户时间无效，请获取最新数据。'],
  ['CONVERSION_OBSERVATION', '无法核实同一笔换汇的订单号、合约或成交数量。请查询，禁止重发。'],
  ['CONVERSION_RECORD', '换汇历史不一致，保留记录并暂停操作。'],
  ['CONVERSION_DISABLED', '本账户未同时启用换汇和同一网关的独立只读权限。'],
  ['CONVERSION_BUSY', '请先核对未决订单和正在处理的审批。'],
  ['CONVERSION_LIMIT', '超出滚动 24 小时换汇额度，费用预留也计入。'],
  ['CONVERSION_CLOCK', '本机时间早于已保存的换汇记录。'],
];
