import { dailyAttribution } from './daily-attribution.ts';
import type {
  HoldingsContributionInput,
  HoldingsContributionRecord,
} from '../../contracts/src/holdings-contribution.ts';
import type {
  AccountReadContext,
  AccountSnapshot,
  HoldingsReportRecord,
} from '../../domain/src/accounts.ts';
import { reportAccountId } from '../../domain/src/accounts.ts';

export interface HoldingsContributionPorts {
  readReport(id: string, context: AccountReadContext): HoldingsReportRecord;
  readSnapshot(id: string, accountId: string, context: AccountReadContext): AccountSnapshot;
  save(
    source: HoldingsReportRecord,
    contribution: HoldingsContributionRecord,
  ): HoldingsReportRecord;
  digest(evidence: HoldingsContributionInput): string;
  now(): number;
  fail(code: string, message: string, status?: number): Error;
}
/** Human research import only; no ledger, broker, approval or execution port. */
export class HoldingsContributionService {
  private readonly ports: HoldingsContributionPorts;
  constructor(ports: HoldingsContributionPorts) {
    this.ports = ports;
  }
  import(
    reportId: string,
    revision: number,
    evidence: HoldingsContributionInput,
    context: AccountReadContext & { authority: 'HUMAN_UI' },
  ): HoldingsReportRecord {
    if (
      context.authority !== 'HUMAN_UI' ||
      !['files', 'broker', 'portfolio', 'market'].every((scope) =>
        context.allowedScopes?.includes(scope),
      )
    )
      throw this.ports.fail(
        'SCOPE_DENIED',
        '导入收益材料须本次明确授权资料、账户、持仓及市场读取。',
        403,
      );
    context.signal?.throwIfAborted();
    context.assertCurrent?.();
    const source = this.ports.readReport(reportId, context);
    if (source.revision !== revision)
      throw this.ports.fail('REVISION_CONFLICT', '简报版本已变化。', 409);
    if (source.importedContribution !== undefined)
      throw this.ports.fail('CONTRIBUTION_SOURCE', '请从原始固定简报导入另一版本。', 409);
    const holdings = source.holdings;
    const nested =
      holdings && typeof holdings === 'object' && !Array.isArray(holdings)
        ? holdings.snapshotId
        : undefined;
    const snapshotId = source.snapshotId ?? nested;
    if (
      typeof snapshotId !== 'string' ||
      (nested !== undefined && nested !== snapshotId) ||
      evidence.snapshotId !== snapshotId ||
      reportAccountId(source) !== evidence.accountId
    )
      throw this.ports.fail('CONTRIBUTION_IDENTITY', '材料账户或固定快照与简报不符。', 409);
    const snapshot = this.ports.readSnapshot(snapshotId, evidence.accountId, context);
    const end = Date.parse(evidence.periodEndAt);
    if (
      !snapshot.asOf ||
      end > Date.parse(snapshot.asOf) ||
      Date.parse(snapshot.asOf) - end > 86_400_000 ||
      Date.parse(evidence.sourceObservedAt) > this.ports.now()
    )
      throw this.ports.fail(
        'CONTRIBUTION_PERIOD',
        '收益期间须在快照时点之前24小时内结束，来源观察不能在未来。',
        409,
      );
    const positions = snapshot.data.positions;
    const ids = new Set<string>();
    const totalCurrencies = new Set(evidence.totals.map((row) => row.currency));
    for (const cash of snapshot.data.cash ?? []) {
      if (typeof cash.currency === 'string' && !totalCurrencies.has(cash.currency))
        throw this.ports.fail(
          'CONTRIBUTION_POSITIONS',
          '材料缺少快照现金币种的净损益合计，未知可明确填null。',
          409,
        );
    }
    for (const position of positions) {
      if (
        typeof position.instrumentId !== 'string' ||
        typeof position.currency !== 'string' ||
        ids.has(position.instrumentId) ||
        !totalCurrencies.has(position.currency)
      )
        throw this.ports.fail(
          'CONTRIBUTION_POSITIONS',
          '快照合约/币种身份不完整、重复或缺少对应币种合计。',
          409,
        );
      ids.add(position.instrumentId);
    }
    for (const row of evidence.rows) {
      const held = positions.find((position) => position.instrumentId === row.instrumentId);
      if (
        row.positionStatus === 'HELD_AT_SNAPSHOT'
          ? !held || held.currency !== row.currency || held.symbol !== row.symbol
          : held !== undefined
      )
        throw this.ports.fail(
          'CONTRIBUTION_POSITIONS',
          '材料的持有/已平仓标记或合约身份与快照不符。',
          409,
        );
    }
    context.signal?.throwIfAborted();
    context.assertCurrent?.();
    const evaluated = this.ports.now();
    if (
      evidence.dailyDetails &&
      dailyAttribution(snapshot, evaluated, evidence).status !== 'RECONCILED'
    )
      throw this.ports.fail(
        'CONTRIBUTION_DAILY',
        '日收益依据与固定快照、成交、现金或净损益不符，未创建新版本。',
        409,
      );
    const contribution: HoldingsContributionRecord = {
      authority: 'HUMAN_IMPORTED_UNVERIFIED',
      sourceReportId: source.id,
      sourceReportRevision: source.revision,
      snapshotRevision: snapshot.revision,
      evidenceSha256: this.ports.digest(evidence),
      importedAt: new Date(evaluated).toISOString(),
      evidence,
    };
    return this.ports.save(source, contribution);
  }
}
