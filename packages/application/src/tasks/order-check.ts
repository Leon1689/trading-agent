import type { TradingTaskInput } from '../../../contracts/src/trading-tasks.ts';
import type {
  TaskDocument,
  TradingTaskDependencies,
} from '../../../domain/src/trading-task-ports.ts';
import { TradingTaskError, checkpoint, isDocument, missing, text } from './common.ts';
import type { TaskState } from './common.ts';

type Refresh = NonNullable<NonNullable<TradingTaskDependencies['orders']>['refreshIntent']>;

function invalidOrder(): never {
  throw new TradingTaskError(
    'ORDER_RECEIPT_IDENTITY',
    '查单结果与原订单不一致，请在券商核对。',
    409,
  );
}

/** A successful tool call says nothing about a previous submission. Preserve its identity across the await. */
export async function checkExistingOrder(
  prior: TaskDocument,
  input: TradingTaskInput<'draft_order'>,
  refresh: Refresh,
  state: TaskState,
): Promise<TaskDocument> {
  const { draftId, expectedRevision } = input;
  if (!draftId || prior.id !== draftId || !isDocument(prior.fields)) invalidOrder();
  const account = text(prior.fields.accountId);
  if (
    !account ||
    (input.accountId && account !== input.accountId) ||
    (state.context.selectedAccountId && account !== state.context.selectedAccountId)
  )
    throw new TradingTaskError('ACCOUNT_MISMATCH', '原草案未绑定本轮所选账户。', 403);
  const version = prior.revision;
  if (
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version <= 0 ||
    (expectedRevision !== undefined && version !== expectedRevision)
  )
    throw new TradingTaskError('VERSION_CONFLICT', '草案版本已变化，请读取当前版本。', 409);
  const fields = { ...prior.fields };
  const brokerId = prior.brokerOrderId;
  checkpoint(state.context);
  const order = await refresh(draftId, state.context);
  checkpoint(state.context);
  if (
    order.id !== draftId ||
    !isDocument(order.fields) ||
    order.fields.accountId !== account ||
    typeof order.revision !== 'number' ||
    !Number.isSafeInteger(order.revision) ||
    order.revision < version
  )
    invalidOrder();
  for (const key of ['symbol', 'conid', 'assetClass', 'side', 'currency', 'quantity']) {
    if (fields[key] !== undefined && order.fields[key] !== fields[key]) invalidOrder();
  }
  if (brokerId != null && order.brokerOrderId !== brokerId) invalidOrder();
  const receiptId = isDocument(order.receipt) ? order.receipt.orderId : null;
  if (
    receiptId != null &&
    (order.brokerOrderId == null || String(receiptId) !== order.brokerOrderId)
  )
    invalidOrder();
  if (order.reconciliation === 'NOT_FOUND_NOT_PROOF_OF_FAILURE') {
    missing(state, 'order.refresh', '本次未查到订单，仅保留上次已知记录。');
    state.nextActions.push('请先在券商核对原订单。未查到不能判定失败，避免重复提交。');
  } else if (order.mode === 'IBKR_PAPER') {
    state.sources.push({
      label: 'order.refresh',
      source: order.synthetic === true ? 'SYNTHETIC' : 'IBKR_PAPER',
      asOf: null,
    });
  }
  return order;
}
