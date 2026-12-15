import {
  ChatTaskResultSchema,
  projectChatTaskResult,
} from '../../contracts/src/chat-task-results.ts';
import type { TaskResult } from '../../contracts/src/trading-tasks.ts';
import type { Language } from '../../contracts/src/language.ts';
import {
  OrderFieldsSchema,
  OrderReceiptSchema,
  OrderStateSchema,
} from '../../contracts/src/orders.ts';
import { legacyOrderStatus, observedOrderState } from '../../domain/src/order-state.ts';
import { orderReceiptQuantities } from '../../domain/src/order-receipt-quantities.ts';
import type { OrderLookup } from './order-question.ts';

const labels = {
  zh: {
    denied: '本次查单缺少订单权限或所选账户不符。请先核对账户和权限。',
    unknown: '本次未取得可以核对的单笔回执。订单状态未知，请在券商核对原订单，避免重复提交。',
    missing: '本次未查到订单。上次记录仅供参考，当前状态未知。请在券商核对原订单，避免重复提交。',
    test: '合成测试，未连接券商',
    read: '本次查单',
    STOCK: '股',
    OPTION: '张',
    ACKNOWLEDGED: '已接收',
    INACTIVE: '未激活',
    PARTIALLY_FILLED: '部分成交',
    FILLED: '全部成交',
    CANCELLED: '已撤销',
    REJECTED: '已拒绝',
    EXPIRED: '已过期',
  },
  'zh-TW': {
    denied: '本次查單缺少訂單權限或所選帳戶不符。請先核對帳戶和權限。',
    unknown: '本次未取得可核對的單筆回執。訂單狀態未知，請向券商核對原訂單，避免重複送出。',
    missing: '本次未查到訂單。上次紀錄僅供參考，目前狀態未知。請向券商核對原訂單，避免重複送出。',
    test: '合成測試，未連線券商',
    read: '本次查單',
    STOCK: '股',
    OPTION: '口',
    INACTIVE: '未啟用',
    ACKNOWLEDGED: '已接收',
    PARTIALLY_FILLED: '部分成交',
    FILLED: '全部成交',
    CANCELLED: '已撤銷',
    REJECTED: '已拒絕',
    EXPIRED: '已過期',
  },
  en: {
    denied: 'Check your selected account and order permissions before looking up this order.',
    unknown:
      'This lookup returned no verifiable single receipt. The order status is unknown. Check with your broker and avoid duplicate submission.',
    missing:
      'No match in this lookup. The previous record is historical. Current status is unknown. Check with your broker and avoid duplicate submission.',
    test: 'Synthetic test, no broker connection',
    read: 'Order lookup',
    STOCK: 'share',
    OPTION: 'contract',
    ACKNOWLEDGED: 'Acknowledged',
    INACTIVE: 'Inactive',
    PARTIALLY_FILLED: 'Partially filled',
    FILLED: 'Filled',
    CANCELLED: 'Cancelled',
    REJECTED: 'Rejected',
    EXPIRED: 'Expired',
  },
};
interface ReceiptContext {
  language: Language;
  allowed: boolean;
  selectedAccountId?: string | null;
}

function orderEnd(value: unknown): value is { isError?: boolean } {
  return Boolean(
    value &&
    typeof value === 'object' &&
    'type' in value &&
    value.type === 'tool_execution_end' &&
    'toolName' in value &&
    value.toolName === 'draft_order',
  );
}
function readOnce(events: readonly unknown[]): Extract<TaskResult, { task: 'draft_order' }> | null {
  const ends = events.filter(orderEnd);
  if (ends.length !== 1 || ends[0]?.isError) return null;
  const projected = projectChatTaskResult(ends[0]);
  if (projected?.type !== 'chat.task.result') return null;
  const parsed = ChatTaskResultSchema.safeParse(projected.payload);
  const result = parsed.data?.result;
  return result?.task === 'draft_order' &&
    result.data?.activity === 'STATUS' &&
    !result.effects.length
    ? result
    : null;
}

// Never copy free-form assistant, broker or tool text into the authoritative receipt summary.
export function checkedOrderAnswer(
  lookup: OrderLookup,
  events: readonly unknown[],
  context: ReceiptContext,
): string {
  const { language, allowed, selectedAccountId } = context;
  const t = labels[language];
  if (!allowed || (selectedAccountId && selectedAccountId !== lookup.accountId)) return t.denied;
  const result = readOnce(events);
  const order = result?.data?.draft;
  const fields = OrderFieldsSchema.safeParse(order?.fields).data;
  if (
    !result ||
    !order ||
    result.data?.accountId !== lookup.accountId ||
    order.id !== lookup.draftId ||
    fields?.accountId !== lookup.accountId ||
    order.mode !== 'IBKR_PAPER' ||
    typeof order.revision !== 'number' ||
    !Number.isSafeInteger(order.revision) ||
    order.revision < 1 ||
    typeof order.synthetic !== 'boolean'
  )
    return t.unknown;
  const origin = order.synthetic ? t.test : 'IBKR PAPER';
  if (
    order.reconciliation === 'NOT_FOUND_NOT_PROOF_OF_FAILURE' &&
    result.status === 'PARTIAL' &&
    result.missing.some((v) => v.field === 'order.refresh')
  )
    return origin + ' · ' + t.missing;
  if (
    result.status !== 'COMPLETE' ||
    result.missing.length ||
    order.reconciliation != null ||
    !result.sources.some(
      (v) =>
        v.label === 'order.refresh' && v.source === (order.synthetic ? 'SYNTHETIC' : 'IBKR_PAPER'),
    )
  )
    return t.unknown;
  const receipt = OrderReceiptSchema.safeParse(order.receipt).data;
  const state = OrderStateSchema.safeParse(order.state).data;
  if (
    !receipt?.snapshot ||
    !state ||
    !fields.assetClass ||
    typeof order.brokerOrderId !== 'string' ||
    !order.brokerOrderId.trim() ||
    receipt.orderId !== order.brokerOrderId ||
    !orderReceiptQuantities({ fields, receipt }).consistent
  )
    return t.unknown;
  const { filledQuantity: filled, remainingQuantity: remaining } = receipt;
  if (filled == null || remaining == null) return t.unknown;
  const observed = observedOrderState(receipt, fields.quantity, fields.assetClass);
  const saved = state.kind === 'AWAITING_HUMAN' ? state.previous : state;
  if (
    observed.kind !== saved.kind ||
    order.status !== legacyOrderStatus(observed) ||
    ('filledQuantity' in saved &&
      (saved.filledQuantity !== Number(filled) || saved.remainingQuantity !== Number(remaining)))
  )
    return t.unknown;
  const kind = observed.kind;
  if (
    kind !== 'INACTIVE' &&
    kind !== 'ACKNOWLEDGED' &&
    kind !== 'PARTIALLY_FILLED' &&
    kind !== 'FILLED' &&
    kind !== 'CANCELLED' &&
    kind !== 'REJECTED' &&
    kind !== 'EXPIRED'
  )
    return t.unknown;
  if (
    (kind === 'ACKNOWLEDGED' || kind === 'PARTIALLY_FILLED') &&
    (!['Submitted', 'PreSubmitted', 'PartiallyFilled', 'Partially Filled'].includes(
      receipt.status ?? '',
    ) ||
      (kind === 'ACKNOWLEDGED' && Number(filled) > 0))
  )
    return t.unknown;
  const unit = t[fields.assetClass];
  const title = [origin, t.read, t[kind]].join(' · ');
  if (language === 'en') {
    const quantity = (value: number | string): string =>
      String(value) + ' ' + unit + (Number(value) === 1 ? '' : 's');
    return title + '. Filled ' + quantity(filled) + ', remaining ' + quantity(remaining) + '.';
  }
  return (
    title +
    '。' +
    (language === 'zh' ? '累计成交 ' : '累計成交 ') +
    String(filled) +
    ' ' +
    unit +
    (language === 'zh' ? '，剩余 ' : '，剩餘 ') +
    String(remaining) +
    ' ' +
    unit +
    '。'
  );
}
