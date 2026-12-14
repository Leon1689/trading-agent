import { StatementLinksSchema } from '../../../../../packages/contracts/src/reconciliation-evidence.ts';
import { UiInputError } from '../../shared/input-error.ts';
import { ReconciliationHumanCreateSchema } from '../../../../../packages/contracts/src/reconciliation.ts';
export function reconciliationInput(
  form: FormData,
  ledgerRevision: number,
  snapshots: readonly { id: string; accountId?: string }[],
): ReturnType<typeof ReconciliationHumanCreateSchema.parse> {
  const accountId = String(form.get('accountId') ?? '');
  const snapshotId = String(form.get('snapshotId') ?? '');
  if (snapshots.filter((row) => row.id === snapshotId && row.accountId === accountId).length !== 1)
    throw new UiInputError('请选择该账户下唯一固定快照。');
  const bindings = String(form.get('bindings') ?? '')
    .split(/\n/)
    .filter((line) => line.trim())
    .map((line) => {
      const parts = line.trim().split(/\s+/);
      if (
        parts.length !== 3 ||
        !/^[A-Z0-9][A-Z0-9.-]{0,23}$/.test(parts[0] ?? '') ||
        !/^[1-9]\d{0,14}$/.test(parts[1] ?? '') ||
        parts[2] !== 'USD'
      )
        throw new UiInputError('每行填写“账本标的 conid USD”；当前只核对已确认USD股票映射。');
      return { symbol: parts[0]!, instrumentId: parts[1]!, currency: parts[2]! };
    });
  if (
    new Set(bindings.map((row) => row.symbol)).size !== bindings.length ||
    new Set(bindings.map((row) => row.instrumentId)).size !== bindings.length
  )
    throw new UiInputError('标的和合约不可重复映射。');
  if (form.get('accountScopeConfirmed') !== 'on')
    throw new UiInputError('请先核对所选账户、快照和合约映射。');
  const ids = form.getAll('ledgerEventId');
  const bookings = form.getAll('cashEventId');
  const executions = form.getAll('linkedExecutionId');
  const contracts = form.getAll('linkedInstrumentId');
  const links = ids.length
    ? StatementLinksSchema.safeParse({
        confirmed: form.get('confirmLinks') === 'on',
        items: ids.map((id, index) => ({
          ledgerEventId: id,
          cashEventId: bookings[index],
          executionId: executions[index] || null,
          instrumentId: contracts[index],
        })),
      })
    : null;
  if (
    (links && !links.success) ||
    [bookings, executions, contracts].some((rows) => rows.length !== ids.length)
  )
    throw new UiInputError('请逐笔核对编号、合约及单位，勿重复关联。');
  return ReconciliationHumanCreateSchema.parse({
    ...(links?.success ? { statementLinks: links.data } : {}),
    ...(form.get('observeCash') === 'on' ? { observeCash: true } : {}),
    ...(form.get('observeExecutions') === 'on'
      ? {
          executionNamespace: {
            provider: String(form.get('executionProvider') ?? ''),
            environment: String(form.get('executionEnvironment') ?? ''),
            namespace: String(form.get('executionNamespace') ?? ''),
            confirmed: form.get('executionConfirmed') === 'on',
          },
        }
      : {}),
    accountId,
    snapshotId,
    ledgerRevision,
    bindings,
    accountScopeConfirmed: true,
    allowedScopes: ['broker', 'ledger'],
  });
}
