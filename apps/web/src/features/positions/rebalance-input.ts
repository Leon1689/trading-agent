import { UiInputError } from '../../shared/input-error.ts';
import { TASK_INPUT_SCHEMAS } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TradingTaskInput } from '../../../../../packages/contracts/src/trading-tasks.ts';

/** Explicit scenario only. This parser never reads an account, browser storage or a quote. */
export function buildRebalanceInput(form: FormData): TradingTaskInput<'research_market'> {
  const value = (name: string): string => {
    const item = form.get(name);
    if (typeof item !== 'string' || !item.trim())
      throw new UiInputError('请填写全部参数；零值也须明确填写。');
    return item.trim();
  };
  if (value('currency') !== 'USD')
    throw new UiInputError('此研究界面当前只处理 USD，不合并其他币种或假设汇率。');
  const rows = value('assets')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (rows.length > 200) throw new UiInputError('最多200个标的。');
  const positions: { symbol: string; quantity: number; price: string }[] = [];
  const targetWeights: Record<string, number> = Object.create(null);
  for (const row of rows) {
    const cells = row.split(',').map((cell) => cell.trim());
    if (cells.length !== 4)
      throw new UiInputError('每行请按“代码,整数股数,单股价格,目标权重小数”填写，不带表头。');
    const [symbol, quantity, price, weight] = cells;
    if (
      !symbol ||
      !quantity ||
      !price ||
      !weight ||
      !/^\d+$/.test(quantity) ||
      !/^(?:0(?:\.\d{1,8})?|1(?:\.0{1,8})?)$/.test(weight)
    )
      throw new UiInputError('股数必须为非负整数；权重使用0到1的小数，不能把50%填成50。');
    if (Object.hasOwn(targetWeights, symbol))
      throw new UiInputError('同一代码重复；请核对后逐个填写，不能自动合并。');
    positions.push({ symbol, quantity: Number(quantity), price });
    targetWeights[symbol] = Number(weight);
  }
  const parsed = TASK_INPUT_SCHEMAS.research_market.safeParse({
    question:
      '按显式单币种情景分析目标权重差异、费用与现金；只生成再平衡研究，不读取账户、不拟单、不交易。',
    calculation: {
      rebalance: {
        currency: value('currency'),
        cash: value('cash'),
        estimatedFeePerOrder: value('estimatedFeePerOrder'),
        minimumTradeValue: value('minimumTradeValue'),
        asOf: value('asOf'),
        inputSource: value('inputSource'),
        positions,
        targetWeights,
      },
    },
  });
  if (!parsed.success)
    throw new UiInputError(
      '请核对代码、金额（最多两位小数）、数量、权重与带时区的ISO数据时间；不会填补缺项。',
    );
  return parsed.data;
}
