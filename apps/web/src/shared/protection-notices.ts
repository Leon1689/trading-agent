import type { ProtectionIssue } from '../../../../packages/contracts/src/execution-protection.ts';
import type { MessageKey } from './messages.ts';
export const explanations: Record<ProtectionIssue, MessageKey> = {
  NO_READ: '尚未复核，请重新读取。',
  READ_PENDING: '上次读取未完成，请重新读取。',
  READ_FAILED: '上次读取失败，旧数据已失效。',
  READ_CHANGED: '账户快照或只读连接已变化。',
  SOURCE: '账户身份或模拟环境未核实。',
  TIME: '来源时间缺失、冲突或已过期。',
  COVERAGE: '快照覆盖或预留资料不足。',
  HOLDINGS: '持仓数量、标识或估值无法核对。',
  OPEN_ORDERS: '有未核清的券商订单。',
  LOCAL_ORDERS: '本地提交或成交仍待对账。',
  CURRENCY: '仅核对单一美元账户。',
  CASH: '现金、已结算现金或预留无法核对。',
  FUNDS: '缺少可核实的美元可用资金。',
  NET_VALUE: '重算净值与来源净值无法核对。',
  NAV_FLOOR: '净值已触及暂停线。',
  DRAWDOWN: '回撤已触及暂停比例。',
  EXPOSURE: '仓位总额超过上限。',
  BUFFER: '剩余资金低于保留额。',
  SHARES: '可用股份不足或已有担保占用。',
  TERMS: '订单或合约口径无法核对。',
  FEES: '无法核实佣金或费用预留不足。',
  PAUSED: '账户已暂停新增提交。',
};

export const protectionFailures: Array<[string, MessageKey]> = Object.entries(explanations).map(
  ([code, label]) => ['PROTECTION_' + code, label],
);
