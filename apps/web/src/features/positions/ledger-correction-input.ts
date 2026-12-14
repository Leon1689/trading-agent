import { UiInputError } from '../../shared/input-error.ts';
import { LedgerCorrectionInputSchema } from '../../../../../packages/contracts/src/ledger-correction.ts';
import type { LedgerCorrectionContext } from '../../../../../packages/contracts/src/ledger-correction.ts';
import type { z } from 'zod';

export function correctionCents(text: string, signed = false): number {
  if (!(signed ? /^-?\d+(?:\.\d{1,2})?$/ : /^\d+(?:\.\d{1,2})?$/).test(text))
    throw new UiInputError('请填写整笔USD金额，最多两位小数；不接受空值、科学计数法或千位分隔符。');
  const negative = text.startsWith('-');
  const [whole, fraction = ''] = (negative ? text.slice(1) : text).split('.');
  const cents = (BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, '0'))) * (negative ? -1n : 1n);
  if (cents > BigInt(Number.MAX_SAFE_INTEGER) || cents < BigInt(-Number.MAX_SAFE_INTEGER))
    throw new UiInputError('金额超出账本安全范围。');
  return Number(cents);
}
export function correctionFromForm(
  form: FormData,
  context: LedgerCorrectionContext,
  target: string,
): z.infer<typeof LedgerCorrectionInputSchema> {
  const text = (key: string): string => String(form.get(key) ?? '').trim();
  const base = {
    revision: context.revision,
    symbol: context.symbol,
    reason: text('reason'),
    sourceRef: text('sourceRef'),
  };
  if (target === 'POSITION') {
    const shares = text('shares');
    if (!/^\d+(?:\.\d{1,6})?$/.test(shares)) throw new UiInputError('股数必须非负且最多六位小数。');
    return validatedCorrection({
      ...base,
      correction: {
        kind: 'POSITION',
        shares: Number(shares),
        nominalCostCents: correctionCents(text('nominalCost')),
        openingNetCents: correctionCents(text('openingNet'), true),
        asOf: text('asOf'),
        note: text('note'),
      },
    });
  }
  if (!target.startsWith('TRADE:') || !context.trades.some((row) => row.id === target.slice(6)))
    throw new UiInputError('请先选择当前页的已记录交易。');
  return validatedCorrection({
    ...base,
    correction: {
      kind: 'OPTION_CASH_FLOW',
      tradeId: target.slice(6),
      grossCents: correctionCents(text('gross')),
      buybackCents: correctionCents(text('buyback')),
      feesCents: correctionCents(text('fees')),
      date: text('date'),
      note: text('note'),
    },
  });
}

function validatedCorrection(input: unknown): z.infer<typeof LedgerCorrectionInputSchema> {
  const result = LedgerCorrectionInputSchema.safeParse(input);
  if (!result.success)
    throw new UiInputError('请核对更正原因、来源、日期及金额范围；缺项不能自动补值。');
  return result.data;
}
