import { WheelDeltaScenarioSchema } from '../../../../../packages/contracts/src/wheel-delta.ts';
import type { WheelDeltaScenario } from '../../../../../packages/contracts/src/wheel-delta.ts';
import { UiInputError } from '../../shared/input-error.ts';
export function wheelDeltaInput(form: FormData): WheelDeltaScenario | undefined {
  const field = (key: string): string => String(form.get(key) ?? '').trim();
  const ids = form.getAll('deltaId').map((id) => String(id).trim());
  const values = form.getAll('deltaValue');
  if (!ids.length && !values.length && !field('deltaCurrency')) return undefined;
  if (!field('accountId') || !field('snapshotId'))
    throw new UiInputError('净 Delta 情景需要账户和固定快照 ID。');
  const result = WheelDeltaScenarioSchema.safeParse({
    currency: field('deltaCurrency').toUpperCase(),
    legs: ids.map((id, i) => ({ instrumentId: id, unitDelta: String(values[i] ?? '').trim() })),
  });
  if (!result.success || new Set(ids).size !== ids.length || ids.length !== values.length)
    throw new UiInputError('请核对三字母币种、唯一合约 ID 和每份 Delta，最多八位小数。');
  return result.data;
}
