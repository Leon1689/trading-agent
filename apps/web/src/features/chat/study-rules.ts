import type { MessageKey } from '../../shared/messages.ts';
import {
  IbkrOptionQuerySchema,
  IbkrOptionReportSchema,
  type IbkrOptionQuery,
  type IbkrOptionReport,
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
type StudyReference = { symbol: string; conid: string; checkedAt: string };
export type StudyRules = {
  symbol: string;
  underlyingConid: string;
  listing: IbkrOptionReport['listing'];
  checkedAt: string;
  observation: IbkrRuleObservation;
  reference?: StudyReference;
};
function reject(key: MessageKey = '有合约、方向、参考股票或来源未核实，本次不展示结果。'): never {
  throw new UiInputError(key);
}
const missingMonth = '返回清单未列出计划到期月，合约未核实。';
const missingStrike = '对应的看涨或看跌清单未列出计划行权价，合约未核实。';
function strikeKey(price: string): bigint {
  const [whole, fraction = ''] = price.split('.');
  return BigInt(whole + fraction.padEnd(4, '0'));
}
function verifyCatalogue(report: IbkrOptionReport): void {
  const { query } = report;
  if (!query.month) {
    if (report.candidates || report.contracts.length || report.calls.length || report.puts.length)
      reject('股票查询混入了期权资料，合约未核实。');
    return;
  }
  if (!report.months.includes(query.month)) reject(missingMonth);
  if (!query.strike || !query.right) reject(missingStrike);
  const strikes = query.right === 'CALL' ? report.calls : report.puts;
  const expected = strikeKey(query.strike);
  if (!strikes.some((price) => strikeKey(price) === expected)) reject(missingStrike);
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
  const crossReference =
    rule.kind === 'PRICE_CONDITION' && rule.reference.symbol !== rule.leg.symbol
      ? rule.reference
      : undefined;
  const count = queries.length + (crossReference ? 1 : 0);
  const identities = new Map<string, StudyReference & { listing: IbkrOptionReport['listing'] }>();
  const tasks = new Set<string>();
  let completedAt = -Infinity;
  const contracts = new Map<string, string>();
  const options = new Set(
    legs.filter((l) => l.assetClass === 'OPTION').map((l) => String(l.conid)),
  );
  let index = 0;
  async function read(query: IbkrOptionQuery): Promise<IbkrOptionReport> {
    signal.throwIfAborted();
    progress(++index, count);
    signal.throwIfAborted();
    const question = ['IBKR PAPER', query.symbol, query.rulesSide].filter(Boolean).join(' · ');
    const result = await client.write(
      '/api/tasks/research_market',
      { selection, allowedScopes: [...scopes], input: { question, ibkrOptions: query } },
      TaskResultSchema,
      'POST',
      signal,
    );
    signal.throwIfAborted();
    if (result.task !== 'research_market' || result.effects.length || result.submitted !== false)
      reject();
    if (!['COMPLETE', 'PARTIAL'].includes(result.status)) {
      const code = result.missing[0]?.field;
      if (code === 'MONTH_NOT_LISTED') reject(missingMonth);
      if (code === 'STRIKE_NOT_LISTED') reject(missingStrike);
      reject();
    }
    // Diagnostics may contradict the selected account but never grant access.
    if (
      result.diagnostics?.accounts?.some(
        (a) => a.accountId !== selection.accountId || !['PAPER', 'UNKNOWN'].includes(a.environment),
      )
    )
      reject('账户或模拟环境未核实，请重新选择账户后查询。');
    if (tasks.has(result.taskId)) reject('不同查询使用了相同的查询编号，来源未核实。');
    tasks.add(result.taskId);
    const report = IbkrOptionReportSchema.safeParse(result.data?.ibkrOptions).data;
    if (!report || !matches(report.query, query)) reject();
    // Each request starts after the previous task completed on the same server.
    const checkedAt = Date.parse(report.checkedAt);
    const generatedAt = Date.parse(result.generatedAt);
    if (
      !Number.isFinite(checkedAt) ||
      !Number.isFinite(generatedAt) ||
      checkedAt < completedAt ||
      checkedAt > generatedAt
    )
      reject('核对时间顺序未核实，请重新查询整组规则。');
    completedAt = generatedAt;
    verifyCatalogue(report);
    function evidence(label: string): boolean {
      const records = result.sources.filter((s) => s.label === label);
      return (
        records.length === 1 &&
        records[0]?.source === 'IBKR_PAPER' &&
        records[0].asOf === report?.checkedAt
      );
    }
    if (
      !evidence('IBKR.PAPER.options') ||
      (query.rulesSide
        ? !evidence('IBKR.PAPER.contractRules')
        : result.sources.some((s) => s.label === 'IBKR.PAPER.contractRules'))
    )
      reject();
    // One symbol must point at the same underlying throughout the read.
    const id = report.underlyingConid;
    const previous = identities.get(query.symbol);
    if (
      options.has(id) ||
      (previous && (previous.conid !== id || previous.listing !== report.listing)) ||
      (contracts.has(id) && contracts.get(id) !== query.symbol)
    )
      reject('底层股票的代码、合约编号或上市地不一致，身份未核实。');
    contracts.set(id, query.symbol);
    identities.set(query.symbol, {
      symbol: query.symbol,
      conid: id,
      checkedAt: report.checkedAt,
      listing: report.listing,
    });
    return report;
  }
  const results: StudyRules[] = [];
  for (const { leg, query } of queries) {
    const report = await read(query);
    signal.throwIfAborted();
    if (
      !report.rules ||
      report.rules.conid !== String(leg.conid) ||
      report.rules.side !== leg.side ||
      report.rules.asset !== leg.assetClass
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
    results.push({
      symbol: leg.symbol,
      checkedAt: report.checkedAt,
      observation: report.rules,
      underlyingConid: report.underlyingConid,
      listing: report.listing,
    });
  }
  if (rule.kind === 'PRICE_CONDITION') {
    if (crossReference) {
      const ref = await read(
        IbkrOptionQuerySchema.parse({ symbol: crossReference.symbol, limit: 1 }),
      );
      signal.throwIfAborted();
      if (ref.rules) reject();
    }
    const reference = identities.get(rule.reference.symbol);
    if (!reference || reference.conid !== String(rule.reference.conid) || !results[0]) reject();
    const { symbol, conid, checkedAt } = reference;
    results[0].reference = { symbol, conid, checkedAt };
  }
  return results;
}
function matches(query: IbkrOptionQuery, expected: IbkrOptionQuery): boolean {
  return JSON.stringify(IbkrOptionQuerySchema.parse(query)) === JSON.stringify(expected);
}

export function blockedMeaning(rule: OrderStudySpec['rule']): MessageKey {
  switch (rule.kind) {
    case 'OCO':
      return '本演练在触发时互斥。IBKR 默认 OCA 按成交联动，不能直接替换。';
    case 'COMBO':
      return rule.legs.some((leg) => leg.assetClass === 'STOCK')
        ? '含股票的智能路由组合可能分腿成交，无法保证本演练要求的整体成交。'
        : '尚未核实整组路由和整体成交条件。';
    case 'STOP_LIMIT':
      return '演练按最新成交价触发。券商的触发口径与起止时间尚未核实。';
    case 'TAKE_PROFIT_LIMIT':
      return '触及止盈价后仍要满足限价。券商触发条件尚未核实。';
    case 'PRICE_CONDITION':
      return '参考股票用于判断是否触发，不参与下单。券商原生触发条件尚未核实。';
  }
}
/** An observed code may still be incompatible. Absence is only a warning, never an approval. */
export function missingStudyTypes(
  rule: OrderStudySpec['rule'],
  observed: IbkrRuleObservation,
): IbkrRuleObservation['types'] {
  const absent: IbkrRuleObservation['types'] = [];
  if ((rule.kind === 'STOP_LIMIT' || rule.kind === 'OCO') && !observed.types.includes('stop_limit'))
    absent.push('stop_limit');
  if ((rule.kind === 'TAKE_PROFIT_LIMIT' || rule.kind === 'OCO') && !observed.types.includes('lit'))
    absent.push('lit');
  if (rule.kind === 'PRICE_CONDITION' && !observed.types.includes('limit')) absent.push('limit');
  return absent;
}
