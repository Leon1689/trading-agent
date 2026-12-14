import { buildPredictionActivityBoard } from './prediction-activity.ts';
import {
  analyzeHoldings,
  derivePlan,
  investmentAllowed,
  knownNumber,
} from '../../domain/src/investment-assistant.ts';
import type {
  HoldingsAnalysis,
  HoldingsSnapshot,
  InvestmentContext,
  InvestmentPorts,
  PlanInput,
  PlanRecord,
} from '../../domain/src/investment-assistant.ts';

export class InvestmentAssistantService {
  private readonly ports: InvestmentPorts;
  constructor(ports: InvestmentPorts) {
    this.ports = ports;
  }
  getPlan(id: string, context: InvestmentContext): PlanRecord {
    const plan = this.ports.plans.require(id);
    if (!investmentAllowed(plan, context))
      throw this.ports.fail('SCOPE_DENIED', '计划包含本轮未授权的私人资料。', 403);
    return plan;
  }
  listPlans(input: { limit?: number; offset?: number }, context: InvestmentContext): PlanRecord[] {
    return this.ports.plans.list(input).filter((plan) => investmentAllowed(plan, context));
  }
  plan(input: PlanInput, context: InvestmentContext): PlanRecord {
    if (
      context.actor === 'model' &&
      !(
        context.allowedScopes?.includes('portfolio') &&
        context.allowedScopes.includes('researchWrite')
      )
    )
      throw this.ports.fail('SCOPE_DENIED', '保存计划需要私人研究和研究写入权限。', 403);
    const prior = input.id ? this.getPlan(input.id, context) : null;
    if (prior && (prior.revision !== input.revision || prior.status === 'ACCEPTED'))
      throw this.ports.fail('PLAN_STATE', '计划已确认或版本已变更；已确认计划请创建新计划。', 409);
    return this.ports.plans.save(
      prior?.id ?? this.ports.newId(),
      derivePlan(input, prior, context, this.ports.fail),
      prior?.revision ?? 0,
    );
  }
  accept(input: { id: string; revision: number }): PlanRecord {
    return this.ports.transaction(() => {
      const plan = this.ports.plans.require(input.id);
      if (
        plan.revision !== input.revision ||
        plan.status !== 'READY' ||
        !plan.fields.name ||
        !plan.fields.weights ||
        !plan.fields.objective
      )
        throw this.ports.fail('PLAN_STATE', '计划尚未完整或版本已变化。', 409);
      const portfolio = this.ports.portfolios.create({
        name: plan.fields.name,
        weights: plan.fields.weights,
        note: plan.fields.objective,
        type: 'RESEARCH_ONLY',
        requiredScopes: plan.requiredScopes,
        investmentPlanId: input.id,
        investmentPlanRevision: input.revision,
      });
      return this.ports.plans.save(
        input.id,
        {
          ...plan,
          status: 'ACCEPTED',
          acceptedAt: new Date(this.ports.now()).toISOString(),
          portfolioId: portfolio.id,
          allocationAuthority: 'HUMAN_ACCEPTED_RESEARCH_PLAN',
          orderSubmitted: false,
        },
        input.revision,
      );
    });
  }
  analyzeSnapshot(snapshot: HoldingsSnapshot): HoldingsAnalysis {
    return analyzeHoldings(snapshot, this.ports.fail);
  }
  holdings(input: { snapshotId: string }): HoldingsAnalysis {
    return this.analyzeSnapshot(this.ports.snapshots.require(input.snapshotId));
  }
  brief(
    input: { snapshotId: string },
    context: InvestmentContext,
  ): Promise<Record<string, unknown>> {
    return this.researchHoldings(this.holdings(input), context);
  }
  async researchHoldings(
    analysis: HoldingsAnalysis,
    context: InvestmentContext,
  ): Promise<Record<string, unknown>> {
    const symbols = analysis.researchSymbols.slice(0, 8);
    const research = symbols.length
      ? await this.ports.researchBrief({ symbols }, context.signal, {
          traceId: context.traceId,
          taskId: context.taskId,
        })
      : null;
    context.signal?.throwIfAborted();
    return {
      holdings: analysis,
      research,
      omittedSymbols: analysis.researchSymbols.slice(8),
      missing: analysis.positions.some((position) =>
        ['OPT', 'OPTION'].includes(position.assetClass ?? ''),
      )
        ? ['option_underlying_mapping_not_inferred']
        : [],
      generatedAt: new Date(this.ports.now()).toISOString(),
      requiredScopes: ['broker', 'portfolio', 'market'],
      orderSubmitted: false,
    };
  }
  async opportunities(
    input: { category?: string; limit?: number },
    context: InvestmentContext,
  ): Promise<Record<string, unknown>> {
    const result = await this.ports.marketScreen(
      { category: input.category ?? 'active', limit: input.limit ?? 10 },
      context.signal,
    );
    context.signal?.throwIfAborted();
    return {
      ...result,
      ranking: 'PROVIDER_SCREEN_ORDER',
      proprietaryHotScore: false,
      data: result.data.map((row) => ({
        ...row,
        researchPrompt: `研究 ${row.symbol ?? row.ticker ?? ''}：核对价格和时点、财报与新闻，解释机会与反例，再询问我的期限、预算及风险偏好；所有交易先生成待我确认的草稿。`,
      })),
    };
  }
  async predictionBoard(
    input: {
      platform: 'kalshi' | 'polymarket';
      ranking: 'volume' | 'lowPrice' | 'movers';
      limit?: number;
    },
    context: InvestmentContext,
  ): Promise<Record<string, unknown>> {
    const result = await this.ports.predictionMarkets(
      { platform: input.platform, limit: input.limit ?? 100 },
      context.signal,
    );
    context.signal?.throwIfAborted();
    if (input.ranking !== 'lowPrice') {
      const activityBoard = buildPredictionActivityBoard(result.data, input.platform);
      const order =
        input.ranking === 'volume' ? activityBoard.volumeOrder : activityBoard.moversOrder;
      return {
        ...result,
        activityBoard,
        ranking: input.ranking,
        coverage: 'RETURNED_PAGE_ONLY',
        data: order.flatMap((id) => result.data.filter((row) => row.id === id)),
        excludedMissing: result.data.length - order.length,
        missing: [
          ...(result.missing ?? []),
          'not_a_global_market_ranking',
          'statistics_window_endpoints_not_supplied',
        ],
      };
    }
    const rows = result.data.map((row) => ({
      ...row,
      displayPrice: knownNumber(row.outcomes?.[0]?.price),
      volume24hValue: knownNumber(row.volume24h),
      priceChange24hValue: knownNumber(row.priceChange24h),
    }));
    const keys = {
      volume: 'volume24hValue',
      lowPrice: 'displayPrice',
      movers: 'priceChange24hValue',
    } as const;
    const key = keys[input.ranking];
    const ranked = rows
      .filter((row) => row[key] !== null)
      .sort((left, right) => {
        const a = left[key];
        const b = right[key];
        if (a === null || b === null) return 0;
        return a - b;
      });
    return {
      ...result,
      data: ranked,
      ranking: input.ranking,
      coverage: 'RETURNED_PAGE_ONLY',
      excludedMissing: rows.length - ranked.length,
      missing: [
        ...(result.missing ?? []),
        'not_a_global_market_ranking',
        'no_subjective_probability_or_expected_return_inferred',
      ],
    };
  }
}
