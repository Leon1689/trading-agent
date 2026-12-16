import { ibkrOptionResearch } from '../ibkr-option-research.ts';
import { companyResearch } from '../company-brief.ts';
import { researchAlpha } from '../alpha-options.ts';
import { researchTaifex } from '../taifex-options.ts';
import { researchDaily } from '../daily-market.ts';
import { researchPublicEvents } from '../public-events.ts';
import { researchFilings } from '../filing-research.ts';
import { declaredEarningsCalendar } from '../earnings-snapshot.ts';
import { reviewSecurity } from '../security-review.ts';
import { analyzePortfolioExposure } from '../portfolio-exposure.ts';
import { earningsCalendarReport } from '../earnings-calendar.ts';
import { compareFinancialSources } from '../financial-comparison.ts';
import { calculateCompounding } from '../../../domain/src/compounding.ts';
import { screenOptionCandidates } from '../option-candidate-screen.ts';
import { MarketOverviewSchema } from '../../../contracts/src/market-overview.ts';
import { CompoundingResultSchema } from '../../../contracts/src/compounding.ts';
import type { TaskValuation } from './valuation.ts';
import type { TradingTaskInput } from '../../../contracts/src/trading-tasks.ts';
import type {
  TaskDocument,
  TaskProviderResult,
  TradingTaskDependencies,
} from '../../../domain/src/trading-task-ports.ts';
import {
  TradingTaskError,
  safeDocument,
  missing,
  requireScope,
  providerView,
  observe,
} from './common.ts';
import type { TaskState, TaskHandler } from './common.ts';

export function createMarketResearchTask(
  dependencies: Pick<TradingTaskDependencies, 'market' | 'documents' | 'calculations' | 'now'>,
  valuation: TaskValuation,
): { researchMarket: TaskHandler<'research_market'> } {
  async function researchMarket(
    input: TradingTaskInput<'research_market'>,
    state: TaskState,
  ): Promise<TaskDocument> {
    if (input.ibkrOptions) return ibkrOptionResearch(input, dependencies, state);
    if (input.companyBrief) return companyResearch(input, dependencies, state);
    const securities: TaskDocument[] = [];
    const documents: TaskDocument[] = [];
    let opportunities: TaskDocument | null = null;
    let overview: TaskDocument | null = null;
    let calendar: TaskDocument | null = null;
    let calendarView = input.calendar ? earningsCalendarReport(input.calendar, null) : undefined;
    let optionChain: TaskDocument | null = null;
    let optionScreening: TaskDocument | null = null;
    let calculation: TaskDocument | null = null;
    let savedReport: TaskDocument | null = null;
    if (input.alphaOptions) {
      const page = await researchAlpha(input, dependencies, state);
      return {
        question: input.question,
        securities: [],
        opportunities: null,
        calendar: null,
        documents: [],
        calculation: null,
        savedReport: null,
        alphaOptions: page ? safeDocument(page) : null,
      };
    }
    if (input.taifex) {
      const page = await researchTaifex(input, dependencies, state);
      return {
        question: input.question,
        securities: [],
        opportunities: null,
        calendar: null,
        documents: [],
        calculation: null,
        savedReport: null,
        taifex: page ? safeDocument(page) : null,
      };
    }
    if (input.daily) {
      const daily = await researchDaily(input, dependencies, state);
      return {
        question: input.question,
        securities: [],
        opportunities: null,
        calendar: null,
        documents: [],
        calculation: null,
        savedReport: null,
        daily: safeDocument(daily),
      };
    }
    if (input.publicEvents) {
      const report = await researchPublicEvents(input, dependencies, state);
      return {
        question: input.question,
        securities: [],
        opportunities: null,
        calendar: null,
        documents: [],
        calculation: null,
        savedReport: null,
        publicEvents: safeDocument(report),
      };
    }
    if (input.filingResearch) {
      if (
        input.calendarFile ||
        input.calendar ||
        input.fileIds.length ||
        input.securityReview ||
        input.symbols.length ||
        input.period ||
        input.financialStatements ||
        input.analysts ||
        input.history ||
        input.overview ||
        input.calculation ||
        input.inspectEventFiles ||
        input.screen ||
        input.options ||
        input.optionScreening ||
        input.saveReport
      )
        throw new TradingTaskError('FILING_RESEARCH_ONLY', '公开申报查询不能混用其他任务参数。');
      const report = await researchFilings(input.filingResearch, dependencies, state);
      return {
        question: input.question,
        securities: [],
        opportunities: null,
        calendar: null,
        documents: [],
        calculation: null,
        savedReport: null,
        filingReport: safeDocument(report),
      };
    }
    if (input.calendarFile) {
      requireScope(state, 'market');
      requireScope(state, 'files');
      const id = input.fileIds[0];
      if (
        !input.calendar ||
        !id ||
        input.fileIds.length !== 1 ||
        input.calendar.page !== 0 ||
        input.calendar.after ||
        !input.calendar.symbols.length ||
        input.securityReview ||
        input.symbols.length ||
        input.period ||
        input.financialStatements ||
        input.analysts ||
        input.history ||
        input.overview ||
        input.calculation ||
        input.inspectEventFiles ||
        input.screen ||
        input.options ||
        input.optionScreening ||
        input.saveReport
      )
        throw new TradingTaskError(
          'CALENDAR_FILE_REQUIRED',
          '请选择一份已导入的完整日历与明确标的。',
        );
      if (!dependencies.documents) throw new TradingTaskError('FILES_DISABLED', '资料不可用。');
      const file = await dependencies.documents.read(id, state.context);
      if (file.id !== id) throw new TradingTaskError('FILE_MISMATCH', '资料与请求不符。', 403);
      const report = declaredEarningsCalendar(input.calendar, file, dependencies.now());
      state.sources.push({
        label: 'calendar-file:' + id,
        source: report.source,
        asOf: report.sourceAsOf,
      });
      state.warnings.push('仅反映指定本地文件的完整性声明，未经发行人或订阅源独立核验。');
      return {
        question: input.question,
        securities: [],
        opportunities: null,
        calendar: null,
        calendarView: safeDocument(report),
        documents: [],
        calculation: null,
        savedReport: null,
      };
    }
    if (input.securityReview) {
      requireScope(state, 'compute');
      requireScope(state, 'market');
      if (
        input.symbols.length !== 1 ||
        !input.history ||
        !input.financialStatements ||
        input.financialStatements.statements.length !== 4 ||
        input.fileIds.length ||
        input.saveReport ||
        input.calculation ||
        input.overview ||
        input.options ||
        input.analysts ||
        input.screen ||
        input.calendar ||
        input.period ||
        input.inspectEventFiles
      )
        throw new TradingTaskError(
          'SECURITY_INPUT_REQUIRED',
          '个股详情只接受一只股票、明确的历史区间和完整的四类财务来源。',
        );
    }
    if (input.optionScreening && !input.options)
      throw new TradingTaskError(
        'OPTION_SCREEN_QUERY_REQUIRED',
        '期权筛选须明确标的、到期范围、方向及来源页上限。',
      );
    const needsMarket =
      !!input.overview ||
      input.symbols.length > 0 ||
      !!input.screen ||
      !!input.calendar ||
      !!input.options ||
      (!input.fileIds.length && !input.calculation && !input.saveReport);
    if (input.saveReport) requireScope(state, 'researchWrite');
    if (needsMarket) requireScope(state, 'market');
    if (input.optionScreening) requireScope(state, 'compute');
    if (input.fileIds.length || input.saveReport) requireScope(state, 'files');
    if (input.calculation) requireScope(state, 'compute');
    if (input.calculation?.portfolioExposure) requireScope(state, 'portfolio');
    if (input.analysts && !input.symbols.length)
      missing(state, 'analysts.symbols', '分析师资料需要明确标的，不能选择默认股票。');
    if (input.history && !input.symbols.length)
      missing(state, 'history.symbols', '历史价格需要明确标的。');
    if (input.financialStatements?.statements.length && !input.symbols.length)
      missing(state, 'financialStatements.symbols', '财务报表需要明确标的。');

    if (needsMarket && !dependencies.market) missing(state, 'market', '行情或研究数据源未配置。');
    if (dependencies.market && needsMarket) {
      if (input.overview) {
        const value = dependencies.market.overview
          ? await observe(state, 'market.overview', () =>
              dependencies.market!.overview!(input.overview!, state.context).then((value) => {
                const report = MarketOverviewSchema.parse(value.data);
                if (JSON.stringify(report.requested) !== JSON.stringify(input.overview))
                  throw new TradingTaskError(
                    'SOURCE_QUERY_MISMATCH',
                    '总览返回范围与请求不一致。',
                    502,
                  );
                return { ...value, data: report };
              }),
            )
          : null;
        if (value) overview = providerView('market.overview', value, state);
        else missing(state, 'market.overview', '市场总览数据源未配置或不可用。');
      }
      for (const ticker of [...new Set(input.symbols)]) {
        const quote = await observe(state, `${ticker}.quote`, () =>
          dependencies.market!.quote({ symbol: ticker }, state.context),
        );
        const profile = await observe(state, `${ticker}.profile`, () =>
          dependencies.market!.profile({ symbol: ticker }, state.context),
        );
        const statements: TaskDocument = {};
        let financials: TaskProviderResult | null = null;
        for (const statement of input.financialStatements?.statements ?? ['income']) {
          const value = await observe(state, `${ticker}.financials.${statement}`, () =>
            dependencies.market!.financials(
              {
                symbol: ticker,
                statement,
                ...(input.financialStatements
                  ? {
                      period: input.financialStatements.period,
                      limit: input.financialStatements.limit,
                    }
                  : {}),
              },
              state.context,
            ),
          );
          statements[statement] = value
            ? providerView(`${ticker}.financials.${statement}`, value, state)
            : null;
          if (statement === 'income') financials = value;
        }
        const history = input.history
          ? await observe(state, `${ticker}.history`, () =>
              dependencies.market!.history(
                {
                  symbol: ticker,
                  ...input.history!,
                },
                state.context,
              ),
            )
          : null;
        const news = await observe(state, `${ticker}.news`, () =>
          dependencies.market!.news({ symbol: ticker, ...input.period, limit: 5 }, state.context),
        );
        const analysts =
          input.analysts && dependencies.market.analysts
            ? await observe(state, `${ticker}.analysts`, () =>
                dependencies.market!.analysts!(
                  { symbol: ticker, ...input.analysts! },
                  state.context,
                ),
              )
            : null;
        if (input.analysts && !dependencies.market.analysts)
          missing(state, `${ticker}.analysts`, '分析师资料服务未配置。');
        securities.push({
          symbol: ticker,
          quote: quote ? providerView(`${ticker}.quote`, quote, state) : null,
          profile: profile ? providerView(`${ticker}.profile`, profile, state) : null,
          financials: financials ? (statements.income ?? null) : null,
          statements,
          ...(input.history
            ? { history: history ? providerView(`${ticker}.history`, history, state) : null }
            : {}),
          news: news ? providerView(`${ticker}.news`, news, state) : null,
          ...(input.analysts
            ? { analysts: analysts ? providerView(`${ticker}.analysts`, analysts, state) : null }
            : {}),
        });
      }
      if (
        !input.symbols.length &&
        !input.screen &&
        !input.calendar &&
        !input.options &&
        !input.overview
      ) {
        const news = await observe(state, 'market.news', () =>
          dependencies.market!.news({ ...input.period, limit: 10 }, state.context),
        );
        if (news)
          securities.push({ symbol: 'MARKET', news: providerView('market.news', news, state) });
      }
      if (input.screen) {
        const value = dependencies.market.screen
          ? await observe(state, 'market.screen', () =>
              dependencies.market!.screen!(input.screen!, state.context),
            )
          : null;
        if (value) opportunities = providerView('market.screen', value, state);
        else missing(state, 'market.screen', '市场榜单不可用。');
      }
      if (input.calendar) {
        const value = dependencies.market.earnings
          ? await observe(state, 'market.earnings', () =>
              dependencies.market!.earnings!(
                {
                  from: input.calendar!.from,
                  to: input.calendar!.to,
                  page: input.calendar!.page,
                  ...(input.calendar!.after ? { after: input.calendar!.after } : {}),
                  limit: input.calendar!.limit,
                },
                state.context,
              ).then((source) => ({
                source,
                report: earningsCalendarReport(input.calendar!, source),
              })),
            )
          : null;
        if (value) {
          calendar = providerView('market.earnings', value.source, state);
          calendarView = value.report;
          missing(
            state,
            'market.earnings.coverage',
            '当前返回范围不足以证明完整日历或确无事件，时间及币种按每行可核对资料解释。',
          );
        } else missing(state, 'market.earnings', '财报日历不可用。');
      }
      if (input.options) {
        if (input.optionScreening) {
          const result = await observe(state, 'market.optionScreening', () =>
            screenOptionCandidates(input.options!, input.optionScreening!, state.context, {
              now: dependencies.now,
              read: (query, context) => dependencies.market!.options(query, context),
            }),
          );
          if (result) {
            optionChain = providerView('market.options', result.firstPage, state);
            optionScreening = safeDocument(result.screening);
            if (!result.screening.sourceExhausted)
              missing(
                state,
                'optionScreening.coverage',
                '只筛选实际读取的有限来源页，未读尽或页读取失败，不代表完整市场。',
              );
            if (result.screening.excluded.some((row) => row.disposition === 'REVIEW'))
              missing(
                state,
                'optionScreening.evidence',
                '部分合约身份、时间或流动性证据不足，未纳入排名。',
              );
          }
        } else {
          const value = await observe(state, 'market.options', () =>
            dependencies.market!.options(input.options!, state.context),
          );
          if (value) optionChain = providerView('market.options', value, state);
        }
      }
    }

    for (const id of [...new Set(input.fileIds)]) {
      if (!dependencies.documents) {
        missing(state, `file:${id}`, '资料读取尚未配置。');
        continue;
      }
      const file = await observe(state, `file:${id}`, () =>
        dependencies.documents!.read(id, state.context),
      );
      if (!file) continue;
      if (file.id !== id) throw new TradingTaskError('FILE_MISMATCH', '资料ID与请求不一致。', 403);
      const inspection =
        input.inspectEventFiles && dependencies.documents.inspectEvents
          ? await observe(state, `file:${id}.events`, () =>
              dependencies.documents!.inspectEvents!(id, state.context),
            )
          : null;
      if (input.inspectEventFiles && !dependencies.documents.inspectEvents)
        missing(state, `file:${id}.events`, '事件检查服务不可用。');
      documents.push(safeDocument({ ...file, eventInspection: inspection }));
      state.sources.push({ label: `file:${id}`, source: file.name, asOf: null });
    }
    if (input.calculation) {
      calculation = { valuation: valuation(input.calculation.valuation, state), compounding: null };
      for (const [field, calculate] of [
        ['portfolioRisk', dependencies.calculations?.portfolioRisk],
        ['optionStrategy', dependencies.calculations?.optionStrategy],
        ['optionRanking', dependencies.calculations?.rankOptions],
        ['technicals', dependencies.calculations?.technicals],
        ['events', dependencies.calculations?.events],
        ['rebalance', dependencies.calculations?.rebalance],
        ['predictionComparison', dependencies.calculations?.predictionComparison],
      ] as const) {
        const parameters = input.calculation[field];
        if (!parameters) continue;
        if (!calculate) {
          missing(state, `calculation.${field}`, '此确定性计算服务未配置。');
          calculation[field] = null;
          continue;
        }
        const result = await observe(state, `calculation.${field}`, () =>
          safeDocument(calculate(safeDocument(parameters))),
        );
        calculation[field] = result;
        if (
          result &&
          ['technicals', 'events', 'rebalance', 'predictionComparison'].includes(field)
        ) {
          state.sources.push({
            label: `calculation:${field}`,
            source: 'USER_SUPPLIED_SCENARIO',
            asOf:
              'asOf' in parameters && typeof parameters.asOf === 'string' ? parameters.asOf : null,
          });
          state.warnings.push(
            `${field}仅根据显式输入计算；不会把模型填写的价格、结算规则或持仓当作已经核对的事实。`,
          );
        }
        for (const item of Array.isArray(result?.missing) ? result.missing : []) {
          if (typeof item === 'string')
            missing(state, `calculation.${field}.${item}`, '计算缺少所列输入。');
        }
      }
      if (input.calculation.portfolioExposure) {
        const report = analyzePortfolioExposure(
          input.calculation.portfolioExposure,
          dependencies.now(),
        );
        calculation.portfolioExposure = safeDocument(report);
        state.sources.push({
          label: 'calculation:portfolioExposure',
          source: 'INPUT_DECLARED_UNVERIFIED',
          asOf: report.valuationAt,
        });
        state.warnings.push(
          '身份、ETF权重和汇率均来自输入声明；计算一致不代表来源已经核实，不读取账户或提交订单。',
        );
        if (!report.complete)
          missing(
            state,
            'calculation.portfolioExposure.coverage',
            '估值、映射或汇率证据不完整，仅显示已知部分，不显示全组合占比。',
          );
      }
      if (input.calculation.compounding) {
        const result = CompoundingResultSchema.parse(
          calculateCompounding(input.calculation.compounding),
        );
        calculation.compounding = safeDocument(result);
        state.warnings.push(...result.assumptions);
        state.sources.push({
          label: 'calculation:compounding',
          source: 'USER_SUPPLIED_SCENARIO',
          asOf: null,
        });
      }
    }
    const securityReview =
      input.securityReview && input.history && input.financialStatements && input.symbols[0]
        ? reviewSecurity(
            {
              symbol: input.symbols[0],
              ...input.history,
              frequency: input.financialStatements.period,
              limit: input.financialStatements.limit,
              now: dependencies.now(),
            },
            securities[0] ?? {},
          )
        : undefined;
    if (securityReview?.sources.some((s) => s.issues.length))
      missing(
        state,
        'securityReview.coverage',
        '个股详情存在缺项或来源限制，请核对各栏的证据状态。',
      );
    const financialComparison =
      securities.length > 1 && input.symbols.length > 1
        ? compareFinancialSources(securities)
        : null;
    if (
      financialComparison &&
      (!financialComparison.groups.length ||
        financialComparison.issues.length > 0 ||
        financialComparison.groups.some((group) =>
          group.metrics.some((metric) => metric.cells.some((cell) => cell.status !== 'AVAILABLE')),
        ))
    )
      missing(
        state,
        'financialComparison.coverage',
        '比较包含缺项、无效来源或修订冲突；只展示同期间与币种的已知记录。',
      );
    if (input.saveReport) {
      if (!dependencies.documents?.saveReport) missing(state, 'saveReport', '报告保存服务未配置。');
      else {
        const result = await observe(state, 'saveReport', () =>
          dependencies.documents!.saveReport!(input.saveReport!, state.context),
        );
        if (result) {
          savedReport = safeDocument(result);
          state.effects.push('SAVED_REPORT');
        }
      }
    }
    return {
      question: input.question,
      securities,
      ...(financialComparison ? { financialComparison: safeDocument(financialComparison) } : {}),
      ...(securityReview ? { securityReview: safeDocument(securityReview) } : {}),
      opportunities,
      ...(input.overview ? { overview } : {}),
      calendar,
      ...(calendarView ? { calendarView: safeDocument(calendarView) } : {}),
      ...(input.options ? { optionChain } : {}),
      ...(input.optionScreening ? { optionScreening } : {}),
      documents,
      calculation,
      savedReport,
    };
  }
  return { researchMarket };
}
