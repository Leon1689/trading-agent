import { UiInputError } from '../../shared/input-error.ts';
import { ResearchFollowPreviewSchema } from '../../../../../packages/contracts/src/research-follow.ts';
import type {
  ResearchSourceRef,
  ResearchFollowPreviewInput,
} from '../../../../../packages/contracts/src/research-follow.ts';
import { allocationMinor } from '../positions/allocation-input.ts';
const text = (form: FormData, key: string): string => {
  const value = String(form.get(key) ?? '').trim();
  if (!value) throw new UiInputError('请明确填写 {field}，不采用默认投资参数。', { field: key });
  return value;
};
export function researchFollowInput(
  form: FormData,
  source: ResearchSourceRef,
  allowedScopes: string[],
): ResearchFollowPreviewInput {
  const parsed = ResearchFollowPreviewSchema.safeParse({
    source,
    allowedScopes,
    capitalMinor: allocationMinor(text(form, 'capital')),
    participationBps: Number(allocationMinor(text(form, 'participation'))),
    cashReserveMinor: allocationMinor(text(form, 'reserve')),
    feePerOrderMinor: allocationMinor(text(form, 'fee')),
    minimumTradeMinor: allocationMinor(text(form, 'minimum')),
    maxSnapshotAgeSeconds: Number(text(form, 'maxAge')),
    currencyReviewed: form.get('currencyReviewed') === 'on',
    snapshot: {
      currency: 'USD',
      authority: 'USER_SUPPLIED_RESEARCH',
      asOf: text(form, 'asOf'),
      source: text(form, 'source'),
      cashMinor: allocationMinor(text(form, 'cash')),
      completeLongOnlyStocks: form.get('complete') === 'on',
      noOpenOrdersOrOtherObligations: form.get('obligations') === 'on',
      positions: text(form, 'positions')
        .split(/\r?\n/)
        .filter((s) => s.trim())
        .map((line) => {
          const parts = line.split(',').map((s) => s.trim());
          if (parts.length !== 3 || !/^\d+$/.test(parts[1] ?? ''))
            throw new UiInputError('每行填写：代码,非负整数股数,单股美元价格。');
          return {
            symbol: parts[0],
            quantity: Number(parts[1]),
            priceMinor: allocationMinor(parts[2] ?? ''),
          };
        }),
    },
  });
  if (!parsed.success)
    throw new UiInputError('请核对跟踪比例、快照、持仓和确认项；不会补齐或转换未知数据。');
  return parsed.data;
}
