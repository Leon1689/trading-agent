import { ProviderError } from '../../domain/src/provider-error.ts';
import { IbkrOptionReportSchema } from '../../contracts/src/ibkr-option-research.ts';
import { IbkrPaperAccountIdSchema } from '../../contracts/src/account-id.ts';
import type { TradingTaskInput } from '../../contracts/src/trading-tasks.ts';
import type { TradingTaskDependencies, TaskDocument } from '../../domain/src/trading-task-ports.ts';
import {
  requireScope,
  missing,
  safeDocument,
  TradingTaskError,
  type TaskState,
} from './tasks/common.ts';
export async function ibkrOptionResearch(
  input: TradingTaskInput<'research_market'>,
  deps: Pick<TradingTaskDependencies, 'market' | 'now'>,
  state: TaskState,
): Promise<TaskDocument> {
  for (const scope of ['market', 'broker', 'compute']) requireScope(state, scope);
  const q = input.ibkrOptions;
  if (
    !q ||
    input.fileIds.length ||
    input.symbols.length ||
    input.inspectEventFiles ||
    Object.keys(input).some(
      (k) => !['question', 'ibkrOptions', 'fileIds', 'symbols', 'inspectEventFiles'].includes(k),
    )
  )
    throw new TradingTaskError(
      'IBKR_OPTIONS_ONLY',
      '请单独查询 IBKR 期权，不与文件、写入或下单混用。',
    );
  const account = IbkrPaperAccountIdSchema.safeParse(state.context.selectedAccountId);
  if (!account.success || !deps.market?.ibkrOptions)
    throw new TradingTaskError(
      'IBKR_PAPER_REQUIRED',
      '请使用 IBKR PAPER 工作台，选定模拟账户并授予本轮市场、计算和券商只读权限。',
      403,
    );
  state.context.assertCurrent?.();
  const result = IbkrOptionReportSchema.parse(
    await deps.market.ibkrOptions(account.data, q, state.context).catch((error: unknown) => {
      if (state.context.signal?.aborted) throw error;
      const messages: Record<string, string> = {
        AMBIGUOUS_UNDERLYING: '没有唯一的美国上市标的，请先核对股票代码和上市地。',
        TIMEOUT: '网关查询超时，无法判断是否存在匹配的合约。',
        ACCOUNT_SCOPE: '请核实唯一的 PAPER 账户、登录和选中状态。',
        STRIKE_NOT_LISTED: 'IBKR 未列出该行权价，请先查询所选月份的行权价列表。',
        MONTH_NOT_LISTED: 'IBKR 未列出该合约月份，请先查询可用月份。',
        RULES_UNAVAILABLE: '当前合约的订单类型或账户范围无法核实。',
        CONTRACT_MISMATCH: '期权合约身份冲突，本次不展示报价。',
      };
      const code =
        error instanceof ProviderError && Object.hasOwn(messages, error.code)
          ? error.code
          : 'IBKR_QUERY_UNAVAILABLE';
      throw new TradingTaskError(
        code,
        messages[code] ?? '本次未能核实 IBKR 期权数据，请检查授权和供应商状态。',
        502,
      );
    }),
  );
  state.context.assertCurrent?.();
  state.context.signal?.throwIfAborted();
  if (
    JSON.stringify(result.query) !== JSON.stringify(q) ||
    Date.parse(result.checkedAt) > deps.now() ||
    result.contracts.some(
      (c) => c.updatedAt && Date.parse(c.updatedAt) > Date.parse(result.checkedAt),
    )
  )
    throw new TradingTaskError('SOURCE_QUERY_MISMATCH', '期权合约或时点与请求不符。', 502);
  if (result.rules) {
    state.sources.push({
      label: 'IBKR.PAPER.contractRules',
      source: 'IBKR_PAPER',
      asOf: result.checkedAt,
    });
    state.warnings.push(
      '合约返回的订单类型和有效期分列，仅限所查方向。不可推断组合兼容、原生 OCO 或交易授权。',
    );
  }
  state.sources.push({ label: 'IBKR.PAPER.options', source: 'IBKR_PAPER', asOf: result.checkedAt });
  if (q.strike && !result.contracts.length)
    missing(state, 'ibkrOptions.contracts', '没有匹配的到期合约。');
  if (result.truncated)
    missing(state, 'ibkrOptions.truncated', '只核对了所选数量的合约，不代表所有到期日。');
  for (const c of result.contracts) {
    if (c.issues.length) missing(state, 'IBKR.' + c.conid, c.issues.join(', '));
  }
  state.warnings.push(
    'IBKR PAPER 只读查询。月份与自然日按 UTC，checkedAt 为查询时点，各合约 updatedAt 才是供应商更新时间。',
  );
  if (q.strike)
    state.warnings.push(
      'IV 为百分数，Greeks 沿用 IBKR 报值，不乘合约乘数。Theta 时距和单个字段的独立时间未知。OI 仅 openInterestExact 非空时有精确张数。冻结、延迟或缺项不能视为可成交。',
    );
  return safeDocument({
    question: input.question,
    securities: [],
    opportunities: null,
    calendar: null,
    documents: [],
    calculation: null,
    savedReport: null,
    ibkrOptions: result,
  });
}
