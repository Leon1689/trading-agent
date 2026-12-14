import {
  ResearchShareRequestSchema,
  ResearchSharePreviewSchema,
  ResearchFollowPreviewSchema,
  ResearchFollowReadSchema,
  ResearchFollowDraftSchema,
  ResearchFollowReportSchema,
  ResearchSourceProjectionSchema,
} from '../../contracts/src/research-follow.ts';
import type {
  ResearchSourceRef,
  ResearchFollowReport,
} from '../../contracts/src/research-follow.ts';
import { researchWeightBasisPoints } from '../../domain/src/research-follow.ts';
import { calculateAllocation } from '../../domain/src/strategy-allocation.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
export interface ResearchFollowContext {
  signal?: AbortSignal;
  authority: 'HUMAN_UI';
}
export interface ResearchFollowPorts {
  readSource(ref: ResearchSourceRef, scopes: readonly string[]): unknown;
  now(): number;
  hash(input: unknown): string;
  repository: {
    transaction<T>(work: () => T): T;
    get(id: string): ResearchFollowReport | null;
    save(value: ResearchFollowReport): void;
    draft(key: string): string | null;
    saveDraft(key: string, id: string): void;
    audit(operation: string, id: string): void;
  };
  paperAccountAllowed(accountId: string): boolean;
  createDraft(input: {
    accountId: string;
    symbol: string;
    side: 'BUY' | 'SELL';
    quantity: number;
    sourceMessage: string;
  }): { id: string };
}

function demand(
  condition: unknown,
  code: string,
  message: string,
  status = 409,
): asserts condition {
  if (!condition) throw new TradingError(code, message, status);
}
/** Private research only. The only order capability creates an incomplete draft. */
export function createResearchFollow(ports: ResearchFollowPorts): ResearchFollow {
  function checkpoint(context: ResearchFollowContext): void {
    context.signal?.throwIfAborted();
    demand(context.authority === 'HUMAN_UI', 'HUMAN_REQUIRED', '需要本人界面操作。', 403);
  }
  function access(
    scopes: readonly string[],
    required: readonly string[],
    context: ResearchFollowContext,
  ): void {
    checkpoint(context);
    demand(
      ['portfolio', ...required].every((s) => scopes.includes(s)),
      'SCOPE_DENIED',
      '来源资料与计算需要分别授权。',
      403,
    );
  }
  function source(
    ref: ResearchSourceRef,
    scopes: readonly string[],
    context: ResearchFollowContext,
  ): ReturnType<typeof ResearchSourceProjectionSchema.parse> {
    access(scopes, [], context);
    const row = ResearchSourceProjectionSchema.parse(ports.readSource(ref, scopes));
    access(scopes, row.requiredScopes, context);
    demand(row.version === ref.version, 'VERSION_CONFLICT', '来源版本已变化，请重新读取。');
    return row;
  }
  function fresh(snapshot: { asOf: string }, maxAge: number): void {
    const age = ports.now() - Date.parse(snapshot.asOf);
    demand(
      age >= 0 && age <= maxAge * 1000,
      'RESEARCH_SNAPSHOT_STALE',
      '研究快照过期或来自未来，请重新核对。',
    );
  }
  function getReport(
    id: string,
    scopes: readonly string[],
    context: ResearchFollowContext,
  ): ResearchFollowReport {
    access(scopes, ['compute'], context);
    const row = ports.repository.get(id);
    demand(row, 'FOLLOW_NOT_FOUND', '研究报告不存在。', 404);
    access(scopes, row.requiredScopes, context);
    return ResearchFollowReportSchema.parse(row);
  }
  return {
    share(raw: unknown, context: ResearchFollowContext) {
      const input = ResearchShareRequestSchema.parse(raw);
      const row = source(input.source, input.allowedScopes, context);
      const rule = row.rule;
      demand(
        rule || (row.weights && Object.keys(row.weights).length > 0),
        'NO_SHAREABLE_PARAMETERS',
        '来源尚无可分享的结构化规则或权重；请先补充研究条件。',
      );
      const document = {
        format: 'RESEARCH_SHARE_V1',
        published: false,
        executable: false,
        title: rule ? '策略规则摘要' : '研究组合',
        sourceVersion: row.version,
        createdAt: new Date(ports.now()).toISOString(),
        currency: row.currency === 'USD' ? 'USD' : null,
        weights: row.weights
          ? Object.entries(row.weights).map(([symbol, weight]) => ({ symbol, weight }))
          : null,
        rule: rule
          ? {
              templateId: rule.templateId,
              symbol: rule.symbol,
              tradeSymbol: rule.tradeSymbol,
              direction: rule.direction,
              schedule: rule.schedule,
              risk: rule.risk,
            }
          : null,
        limitations: [
          '研究视图，不可直接导入执行；没有公开发布。',
          '账户、内部ID、会话、原名称/备注、绝对资金、凭据与来源私有文字均未导出。',
          ...(rule ? ['规则摘要省略部分触发参数与资金，不能当成完整可运行策略。'] : []),
          ...(!row.ready ? ['来源尚未完整接受。'] : []),
        ],
      };
      checkpoint(context);
      return ResearchSharePreviewSchema.parse({
        document,
        contentHash: ports.hash(document),
        excludedFields: [
          'accounts',
          'credentials',
          'internalIds',
          'conversation',
          'name',
          'notes',
          'absoluteAmounts',
          'privateSources',
        ],
      });
    },
    preview(raw: unknown, context: ResearchFollowContext) {
      const input = ResearchFollowPreviewSchema.parse(raw);
      access(input.allowedScopes, ['compute'], context);
      const row = source(input.source, input.allowedScopes, context);
      demand(row.ready && !row.archived, 'STRATEGY_NOT_READY', '跟踪需要已接受且未归档的来源。');
      demand(
        !row.rule && row.weights,
        'WEIGHTED_SOURCE_REQUIRED',
        '此流程只跟踪明确的组合权重；事件规则必须先给出目标持仓，不推测当前信号。',
      );
      demand(
        row.currency === null || row.currency === 'USD',
        'CURRENCY_MISMATCH',
        '当前资金跟踪仅支持USD，不自动换汇。',
      );
      fresh(input.snapshot, input.maxSnapshotAgeSeconds);
      const targets = Object.entries(row.weights).map(([symbol, weight]) => {
        const bps = researchWeightBasisPoints(weight);
        demand(
          bps !== null && bps > 0,
          'WEIGHT_PRECISION',
          '跟踪权重需精确到0.01%；不会静默舍入。',
        );
        return { symbol, weightBps: bps };
      });
      demand(
        targets.length > 0 &&
          targets.length <= 100 &&
          targets.reduce((sum, r) => sum + r.weightBps, 0) === 10000,
        'INVALID_WEIGHTS',
        '来源权重必须明确且合计100%。',
      );
      const calculation = calculateAllocation(
        {
          capitalMinor: input.capitalMinor,
          pauseBelowNavMinor: '0',
          cashReserveMinor: input.cashReserveMinor,
          feePerOrderMinor: input.feePerOrderMinor,
          minimumTradeMinor: input.minimumTradeMinor,
          sleeves: [
            { strategyVersionId: input.source.id, weightBps: input.participationBps, targets },
          ],
        },
        input.snapshot,
      );
      const { allowedScopes: _scopes, ...configuration } = input;
      const sourceHash = ports.hash({ ref: input.source, row });
      const id = ports.hash({ configuration, sourceHash });
      const requiredScopes = [...new Set(['portfolio', 'compute', ...row.requiredScopes])];
      checkpoint(context);
      return ports.repository.transaction(() => {
        const prior = ports.repository.get(id);
        if (prior) {
          access(input.allowedScopes, prior.requiredScopes, context);
          return prior;
        }
        const report = ResearchFollowReportSchema.parse({
          id,
          revision: 1,
          source: input.source,
          createdAt: new Date(ports.now()).toISOString(),
          configuration,
          calculation,
          sourceHash,
          requiredScopes,
          published: false,
          orderSubmitted: false,
        });
        ports.repository.save(report);
        ports.repository.audit('research.follow.created', id);
        return report;
      });
    },
    read(raw: unknown, context: ResearchFollowContext) {
      const input = ResearchFollowReadSchema.parse(raw);
      return getReport(input.id, input.allowedScopes, context);
    },
    draft(raw: unknown, context: ResearchFollowContext) {
      const input = ResearchFollowDraftSchema.parse(raw);
      access(input.allowedScopes, ['compute', 'trade'], context);
      return ports.repository.transaction(() => {
        const report = getReport(input.id, input.allowedScopes, context);
        demand(report.revision === input.revision, 'VERSION_CONFLICT', '报告版本已变化。');
        const row = source(report.source, input.allowedScopes, context);
        demand(
          !row.archived &&
            row.ready &&
            ports.hash({ ref: report.source, row }) === report.sourceHash,
          'VERSION_CONFLICT',
          '来源内容已变化，不沿用旧差额。',
        );
        fresh(report.configuration.snapshot, report.configuration.maxSnapshotAgeSeconds);
        demand(
          ports.paperAccountAllowed(input.accountId),
          'PAPER_ACCOUNT_DENIED',
          '只可选择独立配置白名单中的IBKR Paper账户。',
          403,
        );
        const adjustment = report.calculation.adjustments.find((r) => r.symbol === input.symbol);
        demand(adjustment, 'NO_ADJUSTMENT', '此标的没有可转交的差额。');
        const key = ports.hash({
          report: report.id,
          account: input.accountId,
          symbol: input.symbol,
        });
        const existing = ports.repository.draft(key);
        if (existing) return { draftId: existing, reused: true, orderSubmitted: false as const };
        checkpoint(context);
        const draft = ports.createDraft({
          accountId: input.accountId,
          symbol: adjustment.symbol,
          side: adjustment.side,
          quantity: adjustment.quantity,
          sourceMessage: `Private proportional research ${report.id}; user supplied snapshot ${report.configuration.snapshot.asOf}; reference price ${adjustment.priceMinor} USD cents; contract and fresh broker preview required; not approved.`,
        });
        ports.repository.saveDraft(key, draft.id);
        ports.repository.audit('research.follow.draft', report.id);
        return { draftId: draft.id, reused: false, orderSubmitted: false as const };
      });
    },
  };
}

export interface ResearchFollow {
  share(
    raw: unknown,
    context: ResearchFollowContext,
  ): ReturnType<typeof ResearchSharePreviewSchema.parse>;
  preview(raw: unknown, context: ResearchFollowContext): ResearchFollowReport;
  read(raw: unknown, context: ResearchFollowContext): ResearchFollowReport;
  draft(
    raw: unknown,
    context: ResearchFollowContext,
  ): { draftId: string; reused: boolean; orderSubmitted: false };
}
