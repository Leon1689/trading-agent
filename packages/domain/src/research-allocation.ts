export interface ResearchAllocationInput {
  budget?: number;
  currency?: string;
  riskTolerance?: string;
  maxPositionWeight?: number;
  weights?: Readonly<Record<string, number>>;
  excludedSymbols?: readonly string[];
}
export interface AllocationIssue {
  field: string;
  message: string;
}
interface AllocationBase {
  type: 'RESEARCH_ALLOCATION';
  quantum: '0.01';
  orderSubmitted: false;
}
export type ResearchAllocation = AllocationBase &
  (
    | {
        status: 'NEEDS_INPUT';
        issues: AllocationIssue[];
        rows: [];
      }
    | {
        status: 'READY';
        issues: [];
        currency: string;
        budget: string;
        total: string;
        rounding: 'LARGEST_REMAINDER_SYMBOL_ASC';
        rows: Array<{ symbol: string; weight: number; amount: string }>;
      }
  );

/** Interpret the supplied decimal representation exactly, including exponent notation. */
function ratio(value: number): { numerator: bigint; denominator: bigint } {
  const [mantissa = '', exponent = '0'] = String(value).toLowerCase().split('e');
  const [whole = '', fraction = ''] = mantissa.split('.');
  const power = fraction.length - Number(exponent);
  const digits = BigInt(whole + fraction);
  return power < 0
    ? { numerator: digits * 10n ** BigInt(-power), denominator: 1n }
    : { numerator: digits, denominator: 10n ** BigInt(power) };
}
function amount(units: bigint): string {
  return `${units / 100n}.${String(units % 100n).padStart(2, '0')}`;
}

/** Budget illustration only: no prices, quantities, broker currency rules or execution ports. */
export function allocateResearchBudget(input: ResearchAllocationInput): ResearchAllocation {
  const base: AllocationBase = {
    type: 'RESEARCH_ALLOCATION',
    quantum: '0.01',
    orderSubmitted: false,
  };
  const issues: AllocationIssue[] = [];
  const issue = (field: string, message: string): void => {
    issues.push({ field, message });
  };
  let budgetUnits: bigint | undefined;
  if (input.budget === undefined) issue('budget', '请明确研究预算，不采用默认资金。');
  else if (!Number.isFinite(input.budget) || input.budget <= 0 || input.budget > 1e9)
    issue('budget', '研究预算须大于0且不超过10亿。');
  else {
    const value = ratio(input.budget);
    if ((value.numerator * 100n) % value.denominator !== 0n)
      issue('budget', '请明确到0.01预算单位；不会静默舍入预算。');
    else budgetUnits = (value.numerator * 100n) / value.denominator;
  }
  if (!input.currency || !/^[A-Z]{3}$/.test(input.currency))
    issue('currency', '请明确预算币种；不默认美元或换汇。');
  if (!['CONSERVATIVE', 'MODERATE', 'AGGRESSIVE'].includes(input.riskTolerance ?? ''))
    issue('riskTolerance', '请明确风险偏好；不从聊天语气推断。');
  if (
    input.maxPositionWeight === undefined ||
    !Number.isFinite(input.maxPositionWeight) ||
    input.maxPositionWeight <= 0 ||
    input.maxPositionWeight > 1
  )
    issue('maxPositionWeight', '请明确单一标的权重上限，范围为大于0且不超过1。');
  const entries = Object.entries(input.weights ?? {});
  if (!entries.length || entries.length > 30)
    issue('weights', '请给出1到30个标的及权重，不自动生成资产配置。');
  const parts: Array<{ symbol: string; weight: number; numerator: bigint; denominator: bigint }> =
    [];
  for (const [symbol, weight] of entries) {
    if (
      !/^[A-Z0-9.\-]{1,24}$/.test(symbol) ||
      !Number.isFinite(weight) ||
      weight <= 0 ||
      weight > 1
    ) {
      issue('weights', `${symbol}的代码或权重无效。`);
      continue;
    }
    if (input.maxPositionWeight !== undefined && weight > input.maxPositionWeight)
      issue('weights', `${symbol}超过单一标的权重上限。`);
    if (input.excludedSymbols?.includes(symbol)) issue('weights', `${symbol}在明确排除列表中。`);
    parts.push({ symbol, weight, ...ratio(weight) });
  }
  const denominator = parts.reduce(
    (max, part) => (part.denominator > max ? part.denominator : max),
    1n,
  );
  const sum = parts.reduce(
    (total, part) => total + part.numerator * (denominator / part.denominator),
    0n,
  );
  if (parts.length && sum !== denominator)
    issue('weights', '十进制权重合计必须精确为1；不会静默归一化。');
  if (issues.length || budgetUnits === undefined || !input.currency)
    return { ...base, status: 'NEEDS_INPUT', issues, rows: [] };

  const totalUnits = budgetUnits;
  const rows = parts.map((part) => {
    const weighted = totalUnits * part.numerator * (denominator / part.denominator);
    return { ...part, units: weighted / denominator, remainder: weighted % denominator };
  });
  let remaining = totalUnits - rows.reduce((total, row) => total + row.units, 0n);
  const ranked = [...rows].sort((left, right) =>
    left.remainder === right.remainder
      ? left.symbol < right.symbol
        ? -1
        : left.symbol > right.symbol
          ? 1
          : 0
      : left.remainder > right.remainder
        ? -1
        : 1,
  );
  for (const row of ranked) {
    if (remaining === 0n) break;
    row.units += 1n;
    remaining -= 1n;
  }
  return {
    ...base,
    status: 'READY',
    issues: [],
    currency: input.currency,
    budget: amount(totalUnits),
    total: amount(rows.reduce((total, row) => total + row.units, 0n)),
    rounding: 'LARGEST_REMAINDER_SYMBOL_ASC',
    rows: rows.map((row) => ({
      symbol: row.symbol,
      weight: row.weight,
      amount: amount(row.units),
    })),
  };
}
