import { UiInputError } from '../../shared/input-error.ts';
import { ExecutionBudgetSaveSchema } from '../../../../../packages/contracts/src/execution-budget.ts';
import type { ExecutionBudgetSave } from '../../../../../packages/contracts/src/execution-budget.ts';
export function budgetMinor(text: string): string {
  if (!/^\d{1,20}(?:\.\d{1,2})?$/.test(text.trim()))
    throw new UiInputError('请使用非负美元金额，最多两位小数。');
  const [whole, fraction = ''] = text.trim().split('.');
  return (BigInt(whole ?? '0') * 100n + BigInt(fraction.padEnd(2, '0'))).toString();
}
export function budgetDollars(minor: string): string {
  const value = BigInt(minor);
  return `${value / 100n}.${String(value % 100n).padStart(2, '0')}`;
}
export function executionBudgetInput(
  form: FormData,
  accountId: string,
  revision: number,
): ExecutionBudgetSave {
  const shares = String(form.get('shares') ?? '').trim();
  const shareLimits = shares
    ? shares.split(/\r?\n/).map((line) => {
        const parts = line.trim().split(/\s+/);
        if (parts.length !== 2) throw new UiInputError('每行股份额度须为：标的代码 股数。');
        return { symbol: parts[0], shares: parts[1] };
      })
    : [];
  const frequency = String(form.get('frequency') ?? '').trim();
  const minutes = String(form.get('minutes') ?? '').trim();
  if (!/^\d+$/.test(frequency) || !/^\d+$/.test(minutes))
    throw new UiInputError('订单频率和窗口分钟须为明确的正整数。');
  const action = String(form.get('guardAction') ?? 'KEEP');
  const enabled = form.has('protect');
  const remove = action === 'REMOVE';
  const invalid = (): never => {
    throw new UiInputError(
      '请核对净值、总仓位、保留资金、回撤基点和有效秒数，并单独确认保护设置。',
    );
  };
  if (
    !['KEEP', 'RESET', 'REMOVE'].includes(action) ||
    (!enabled && action !== 'KEEP') ||
    (enabled && !form.has('ackProtect'))
  )
    invalid();
  const positive = (key: string, max: number): number => {
    const raw = String(form.get(key) ?? '').trim();
    if (!/^[1-9]\d{0,4}$/.test(raw) || Number(raw) > max) invalid();
    return Number(raw);
  };
  const protection =
    enabled && !remove
      ? {
          pauseAtNavMinor: budgetMinor(String(form.get('pauseNav') ?? '')),
          maxGrossMinor: budgetMinor(String(form.get('maxGross') ?? '')),
          minCashMinor: budgetMinor(String(form.get('minCash') ?? '')),
          maxDrawdownBps: positive('maxDrawdownBps', 10000),
          maxAgeSeconds: positive('maxAgeSeconds', 3600),
        }
      : null;
  if (protection && (protection.pauseAtNavMinor === '0' || protection.maxGrossMinor === '0'))
    invalid();
  const result = ExecutionBudgetSaveSchema.safeParse({
    ...(enabled ? { acknowledgeProtection: true } : {}),
    ...(protection ? { protection } : {}),
    ...(action === 'RESET' ? { resetProtection: true } : {}),
    ...(remove ? { removeProtection: true } : {}),
    accountId,
    revision,
    currency: 'USD',
    status: String(form.get('status')),
    cashLimitMinor: budgetMinor(String(form.get('cash') ?? '')),
    feeReserveMinor: budgetMinor(String(form.get('fee') ?? '')),
    shareLimits,
    maxOrdersPerWindow: Number(frequency),
    windowMs: Number(minutes) * 60000,
    acknowledgedAllocationBasis: form.get('ack') === 'on',
  });
  if (!result.success)
    throw new UiInputError('额度设置无效，请核对账户、版本、金额、股份、窗口和本人确认。');
  return result.data;
}
