import {
  IbkrOptionQuerySchema,
  IbkrOptionReportSchema,
  type IbkrOptionQuery,
  type IbkrRuleObservation,
} from '../../../../../packages/contracts/src/ibkr-option-research.ts';
import {
  OrderStudySpecSchema,
  type OrderStudySpec,
} from '../../../../../packages/contracts/src/order-study.ts';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { UiInputError } from '../../shared/input-error.ts';

const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const scopes = ['broker', 'market', 'compute'];
type Ticket = { accountId: string; revision: number };
export type StudyRules = { symbol: string; checkedAt: string; observation: IbkrRuleObservation };
function reject(): never {
  throw new UiInputError('有合约、方向或来源未核实，本次不展示任何一腿的结果。');
}
/** No plan ID, trigger, price limit, position size or account name in research text. */
export async function studyRules(
  client: Pick<ApiClient, 'write'>,
  input: OrderStudySpec,
  selection: Ticket,
  allowed: readonly string[],
  signal: AbortSignal,
  progress: (current: number, total: number) => void,
): Promise<StudyRules[]> {
  const parsed = OrderStudySpecSchema.safeParse(input);
  if (
    !parsed.success ||
    selection.accountId !== parsed.data.accountId ||
    !Number.isSafeInteger(selection.revision) ||
    selection.revision < 1 ||
    ![...scopes, 'portfolio', 'trade'].every((s) => allowed.includes(s))
  )
    reject();
  const { rule } = parsed.data;
  const legs = rule.kind === 'COMBO' ? rule.legs : [rule.leg];
  const queries = legs.map((leg) => {
    const q = IbkrOptionQuerySchema.safeParse({
      symbol: leg.symbol,
      rulesSide: leg.side,
      limit: 1,
      ...(leg.assetClass === 'OPTION'
        ? {
            expiration: leg.expiration,
            strike: leg.strike,
            right: leg.right,
            month:
              String(months[Number(leg.expiration.slice(5, 7)) - 1]) + leg.expiration.slice(2, 4),
          }
        : {}),
    });
    if (!q.success) reject();
    return { leg, query: q.data };
  });
  const results: StudyRules[] = [];
  for (const { leg, query } of queries) {
    signal.throwIfAborted();
    progress(results.length + 1, queries.length);
    const result = await client.write(
      '/api/tasks/research_market',
      {
        selection,
        allowedScopes: [...scopes],
        input: { question: 'IBKR PAPER · ' + leg.symbol + ' · ' + leg.side, ibkrOptions: query },
      },
      TaskResultSchema,
      'POST',
      signal,
    );
    signal.throwIfAborted();
    if (
      result.task !== 'research_market' ||
      result.effects.length ||
      result.submitted ||
      !['COMPLETE', 'PARTIAL'].includes(result.status)
    )
      reject();
    const report = IbkrOptionReportSchema.safeParse(result.data?.ibkrOptions).data;
    if (
      !report?.rules ||
      !matches(report.query, query) ||
      report.rules.conid !== String(leg.conid) ||
      report.rules.side !== leg.side ||
      report.rules.asset !== leg.assetClass ||
      !result.sources.some(
        (s) =>
          s.label === 'IBKR.PAPER.contractRules' &&
          s.source === 'IBKR_PAPER' &&
          s.asOf === report.checkedAt,
      ) ||
      Date.parse(report.checkedAt) > Date.parse(result.generatedAt)
    )
      reject();
    const contract = report.contracts[0];
    if (
      leg.assetClass === 'OPTION' &&
      (!contract ||
        contract.multiplier !== String(leg.multiplier) ||
        contract.expiration !== leg.expiration ||
        contract.right !== leg.right ||
        contract.conid !== String(leg.conid))
    )
      reject();
    results.push({ symbol: leg.symbol, checkedAt: report.checkedAt, observation: report.rules });
  }
  return results;
}
function matches(query: IbkrOptionQuery, expected: IbkrOptionQuery): boolean {
  return JSON.stringify(IbkrOptionQuerySchema.parse(query)) === JSON.stringify(expected);
}
