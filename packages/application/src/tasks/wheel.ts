import { stockCost } from '../../../domain/src/stock-cost.ts';
import type { TaskAccountSnapshot } from '../../../domain/src/trading-task-ports.ts';
import type { WheelBrief } from '../../../contracts/src/wheel-brief.ts';
import { accountWheelBrief } from '../wheel-account-brief.ts';
import { accountEvidenceIssue } from '../wheel-brief-collateral.ts';
import type { TaskValuation } from './valuation.ts';
import type { TradingTaskInput } from '../../../contracts/src/trading-tasks.ts';
import type {
  TaskDocument,
  TradingTaskDependencies,
} from '../../../domain/src/trading-task-ports.ts';
import {
  TradingTaskError,
  isDocument,
  records,
  safeDocument,
  missing,
  requireScope,
  providerView,
  observe,
  decimal,
  format,
} from './common.ts';
import type { TaskState, TaskHandler } from './common.ts';
import type { TaskAccountReader, LedgerRead } from './account-reader.ts';

/** An existing obligation may also cover working orders. Only held short calls can be bought back. */
function matchesHeldCall(brief: WheelBrief, input: TradingTaskInput<'suggest_cc_roll'>): boolean {
  const { positionId, close, wheel } = input;
  const id = positionId ?? close?.obligationId;
  if (!id) return true;
  const matches = brief.shortOptions.filter((row) => row.instrumentId === id);
  const held = matches[0];
  if (
    matches.length !== 1 ||
    !held ||
    held.underlyingSymbol !== input.symbol ||
    held.right !== 'CALL' ||
    held.missing.length ||
    !held.expiration ||
    !brief.asOf ||
    held.expiration < brief.asOf.slice(0, 10)
  )
    return false;
  if (!close) return true;
  const obligations = wheel?.existingObligations?.filter((row) => row.id === close.obligationId);
  const old = obligations?.[0];
  return (
    id === close.obligationId &&
    obligations?.length === 1 &&
    !!old &&
    old.strategy === 'CC' &&
    old.symbol === input.symbol &&
    old.currency === held.currency &&
    old.standardDeliverableVerified === true &&
    old.multiplier === close.multiplier &&
    held.multiplier === String(close.multiplier) &&
    decimal(held.strike) === decimal(old.strike) &&
    Number(held.contracts) >= close.contracts &&
    Number(held.contracts) <= (old.contracts ?? 0)
  );
}

export function createWheelTasks(
  dependencies: Pick<TradingTaskDependencies, 'now' | 'calculations' | 'market'>,
  reader: TaskAccountReader,
  valuation: TaskValuation,
): {
  assessPosition: TaskHandler<'assess_position'>;
  suggestCcRoll: TaskHandler<'suggest_cc_roll'>;
  suggestCsp: TaskHandler<'suggest_csp'>;
} {
  const { snapshot, ledgerPosition } = reader;
  async function positionInputs(
    input: {
      symbol: string;
      accountId?: string;
      snapshotId?: string;
      wheel?: TradingTaskInput<'assess_position'>['wheel'];
      deltaScenario?: TradingTaskInput<'assess_position'>['deltaScenario'];
    },
    state: TaskState,
    strategy: 'CC' | 'CSP',
  ): Promise<PositionInputs> {
    if (input.deltaScenario && (!input.accountId || !input.snapshotId))
      throw new TradingTaskError('SNAPSHOT_REQUIRED', '净 Delta 情景需要明确的账户和固定快照。');
    if (input.snapshotId && !input.accountId)
      throw new TradingTaskError('ACCOUNT_REQUIRED', '指定快照时必须同时指定账户。');
    const account = input.accountId
      ? await snapshot(input.accountId, input.snapshotId, state)
      : null;
    const ledgerRead =
      account && input.accountId
        ? await ledgerPosition(input.symbol, input.accountId, state)
        : null;
    const ledger = ledgerRead?.accountScopeConfirmed ? ledgerRead : null;
    const wheel = safeDocument(input.wheel ?? {});
    if (input.accountId) {
      if (!account) {
        state.status = 'BLOCKED';
        return { account, ledger, wheel: null };
      }
      // Model-provided evidence cannot turn an unbound ledger into an account-confirmed position.
      const conflictingCurrency =
        ledger && wheel.currency !== undefined && wheel.currency !== ledger.currency;
      if (conflictingCurrency) {
        missing(state, 'wheel.currency', '请求币种与绑定账本不符，不能将该账本成本用于本次假设。');
        state.status = 'BLOCKED';
      }
      wheel.position =
        ledger && !conflictingCurrency
          ? {
              shares: ledger.shares,
              nominalCost: ledger.nominalCost,
              netPremium: ledger.netPremium,
              confirmed: ledger.accountScopeConfirmed && ledger.accountId === input.accountId,
            }
          : { confirmed: false };
      if (ledger && wheel.currency === undefined && /^[A-Z]{3}$/.test(ledger.currency))
        wheel.currency = ledger.currency;
      const mismatch = accountEvidenceIssue(
        account,
        input.symbol,
        strategy,
        wheel,
        dependencies.now(),
      );
      if (mismatch) missing(state, 'wheel.collateral', '固定账户快照不能核实全部占用。' + mismatch);
      const quality = isDocument(wheel.dataQuality) ? wheel.dataQuality : {};
      const coverage = isDocument(account.data.coverage) ? account.data.coverage : {};
      wheel.dataQuality = {
        ...quality,
        asOf: Number.isFinite(Date.parse(account.asOf ?? '')) ? account.asOf : null,
        fresh:
          quality.fresh === true &&
          Number.isFinite(Date.parse(account.asOf ?? '')) &&
          Date.parse(account.asOf ?? '') <= dependencies.now() &&
          account.mode !== 'synthetic',
        complete: !mismatch && quality.complete === true && coverage.positionsComplete === true,
        reconciled:
          ledger?.accountScopeConfirmed === true &&
          ledger.accountId === input.accountId &&
          quality.reconciled === true,
      };
      state.warnings.push('账户分析不把模型填写的confirmed字段当作人类账户映射或交易授权。');
      const accountWheel = accountWheelBrief(
        account,
        ledger ? { revision: ledger.revision, positions: [ledger] } : null,
        dependencies.now(),
        state,
        { symbol: input.symbol, scenario: input.deltaScenario },
      );
      return { account, ledger: ledgerRead, wheel, accountWheel };
    } else {
      state.warnings.push('此结果使用显式输入情景，不代表券商持仓已经核对。');
    }
    return { account, ledger, wheel };
  }

  function wheelAnalysis(
    symbol: string,
    strategy: 'CC' | 'CSP',
    evidence: TaskDocument | null,
    state: TaskState,
  ): TaskDocument | null {
    if (!evidence) return null;
    if (!dependencies.calculations) {
      missing(state, 'calculation', 'Wheel计算服务不可用。');
      return null;
    }
    if (typeof evidence.currency !== 'string' || !/^[A-Z]{3}$/.test(evidence.currency)) {
      missing(state, 'wheel.currency', '请明确策略币种；未知币种不能默认为USD。');
      return null;
    }
    const result = safeDocument(
      dependencies.calculations.wheel({
        ...evidence,
        dataQuality: {
          ...(isDocument(evidence.dataQuality) ? evidence.dataQuality : {}),
          checkedAt: new Date(dependencies.now()).toISOString(),
        },
        symbol,
        strategy,
        candidates: evidence.candidates ?? [],
      }),
    );
    for (const reason of Array.isArray(result.reviewReasons) ? result.reviewReasons : []) {
      if (typeof reason === 'string') missing(state, 'wheel.review', reason);
    }
    if (result.decision === 'BLOCK') state.status = 'BLOCKED';
    return result;
  }

  async function assessPosition(
    input: TradingTaskInput<'assess_position'>,
    state: TaskState,
  ): Promise<TaskDocument> {
    if (input.showStockCost) {
      requireScope(state, 'compute');
      if (
        Object.keys(input).some((key) => !['symbol', 'showStockCost', 'strategy'].includes(key)) ||
        input.strategy !== 'CC'
      )
        throw new TradingTaskError(
          'LOCAL_DISPLAY_ONLY',
          '查看个人成本仅使用股票代码，不能混用账户或试算参数。',
        );
      // The model receives the type of card only. The authenticated human UI performs its own read.
      state.warnings.push(
        '仅请求在本机显示股票成本。模型无法知道是否持股、是否已记账或具体金额，请查看本机卡片。',
      );
      return safeDocument({
        symbol: input.symbol,
        localDisplay: 'STOCK_COST',
        accountId: null,
        snapshotId: null,
        brokerPositions: [],
        ledger: null,
        wheel: null,
        valuation: null,
        scenarios: null,
      });
    }
    if (input.costScenario) {
      requireScope(state, 'compute');
      if (
        Object.keys(input).some((key) => !['symbol', 'costScenario', 'strategy'].includes(key)) ||
        input.strategy !== 'CC'
      )
        throw new TradingTaskError('SCENARIO_ONLY', '假设成本不能与账户、快照或其他评估混合。');
      const costAnalysis = stockCost(input.costScenario, 'HYPOTHETICAL');
      state.warnings.push('仅使用明确给出的假设总额。未读取账户、未记账，不包含未实现期权损益。');
      if (costAnalysis.actualPerShare === null)
        missing(state, 'shares', '无持股，保留累计净额，不计算每股成本。');
      return safeDocument({
        symbol: input.symbol,
        accountId: null,
        snapshotId: null,
        brokerPositions: [],
        ledger: null,
        wheel: null,
        valuation: null,
        scenarios: null,
        costAnalysis,
      });
    }
    const context = await positionInputs(input, state, input.strategy);
    const value = valuation(input.valuation, state);
    let scenarios: TaskDocument | null = null;
    if (input.shocks) {
      if (
        !input.valuation ||
        input.valuation.volatility === undefined ||
        input.signedContracts === undefined ||
        input.multiplier === undefined
      ) {
        missing(state, 'scenarios', '情景需要完整定价输入、有符号张数和已核验乘数。');
      } else if (
        input.shocks.some(
          (shock) =>
            shock.spotChangePct === undefined ||
            shock.volatilityChange === undefined ||
            shock.daysElapsed === undefined,
        )
      ) {
        missing(
          state,
          'scenarios.shocks',
          '每个情景均需明确价格变化、波动率变化及经过天数；未填项不默认零。',
        );
      } else if (dependencies.calculations) {
        scenarios = safeDocument(
          dependencies.calculations.scenario(
            safeDocument({
              option: input.valuation,
              shocks: input.shocks,
              signedContracts: input.signedContracts,
              multiplier: input.multiplier,
            }),
          ),
        );
      }
    }
    const analysis =
      input.wheel || input.accountId
        ? wheelAnalysis(input.symbol, input.strategy, context.wheel, state)
        : null;
    if (!input.accountId && !input.wheel && !input.valuation)
      missing(state, 'position', '请提供账户/快照、Wheel情景或期权估值输入。');
    return safeDocument({
      symbol: input.symbol,
      accountId: input.accountId ?? null,
      snapshotId: context.account?.id ?? null,
      ...(context.accountWheel ? { accountWheel: safeDocument(context.accountWheel) } : {}),
      brokerPositions: records(context.account?.data.positions).filter(
        (row) => row.symbol === input.symbol,
      ),
      ledger: context.ledger,
      wheel: analysis,
      valuation: value,
      scenarios,
    });
  }

  async function optionChain(
    input: { symbol: string; constraints?: TradingTaskInput<'suggest_csp'>['constraints'] },
    right: 'CALL' | 'PUT',
    state: TaskState,
  ): Promise<TaskDocument | null> {
    if (!input.constraints) return null;
    requireScope(state, 'market');
    if (!dependencies.market) {
      missing(state, 'optionChain', '期权行情源未配置。');
      return null;
    }
    const value = await observe(state, 'optionChain', () =>
      dependencies.market!.options(
        { symbol: input.symbol, right, ...input.constraints!, limit: input.constraints!.limit },
        state.context,
      ),
    );
    return value ? providerView('optionChain', value, state) : null;
  }

  async function suggestCcRoll(
    input: TradingTaskInput<'suggest_cc_roll'>,
    state: TaskState,
  ): Promise<TaskDocument> {
    if (input.constraints) requireScope(state, 'market');
    const context = await positionInputs(input, state, 'CC');
    const chain = await optionChain(input, 'CALL', state);
    let evidence = context.wheel;
    let roll: TaskDocument | null = null;
    if (context.accountWheel && !matchesHeldCall(context.accountWheel, input)) {
      missing(
        state,
        'positionId',
        '指定旧仓与本账户快照中的实际短 Call 不符，请核对合约身份、到期、币种、乘数与张数。',
      );
      evidence = null;
      state.status = 'BLOCKED';
    }
    if (input.close && evidence) {
      const price = decimal(input.close.buybackPrice);
      const fees = decimal(input.close.fees);
      const heldPosition = isDocument(evidence.position) ? evidence.position : null;
      const premium = decimal(heldPosition?.netPremium);
      const obligations = records(evidence.existingObligations);
      const old = obligations.filter((row) => row.id === input.close!.obligationId);
      if (
        price === null ||
        price < 0n ||
        fees === null ||
        fees < 0n ||
        premium === null ||
        old.length !== 1 ||
        old[0]?.symbol !== input.symbol ||
        old[0]?.strategy !== 'CC' ||
        old[0]?.multiplier !== input.close.multiplier ||
        typeof old[0]?.contracts !== 'number' ||
        old[0].contracts < input.close.contracts
      ) {
        missing(state, 'close', '买回价格、费用、旧合约身份、乘数、张数或原累计P无法核对。');
        evidence = null;
      } else {
        const buyback =
          price * BigInt(input.close.contracts) * BigInt(input.close.multiplier) + fees;
        const remaining = old[0].contracts - input.close.contracts;
        const remainingObligations = obligations.filter(
          (row) => row.id !== input.close!.obligationId,
        );
        if (remaining > 0) remainingObligations.push({ ...old[0], contracts: remaining });
        evidence = {
          ...evidence,
          position: { ...heldPosition, netPremium: format(premium - buyback) },
          existingObligations: remainingObligations,
        };
        roll = {
          obligationId: input.close.obligationId,
          closeContracts: input.close.contracts,
          buybackCostIncludingFees: format(buyback),
          premiumBefore: format(premium),
          premiumAfterBuyback: format(premium - buyback),
          futureNewPremiumIncluded: false,
          ledgerUpdated: false,
        };
        state.warnings.push(
          '滚动结果是假设旧腿已按输入价格买回的情景；真实两腿可能分别成交，需再次核对覆盖。',
        );
      }
    } else
      missing(state, 'close', '滚动对比需要旧合约、明确买回价格/费用；仍可查看未滚动的覆盖约束。');
    return {
      symbol: input.symbol,
      accountId: input.accountId ?? null,
      snapshotId: context.account?.id ?? null,
      ...(context.accountWheel ? { accountWheel: safeDocument(context.accountWheel) } : {}),
      optionChain: chain,
      analysis: wheelAnalysis(input.symbol, 'CC', evidence, state),
      roll,
      alternatives: [
        'HOLD_WITH_EXISTING_OBLIGATIONS',
        'CLOSE_AFTER_HUMAN_REVIEW',
        'ROLL_WITH_NEW_PREVIEW_AND_HUMAN_CONFIRMATION',
      ],
    };
  }

  async function suggestCsp(
    input: TradingTaskInput<'suggest_csp'>,
    state: TaskState,
  ): Promise<TaskDocument> {
    if (input.constraints) requireScope(state, 'market');
    const context = await positionInputs(input, state, 'CSP');
    if (input.accountId && context.wheel) {
      // Account cash needs an explicit gross-settled definition; model evidence alone is not reconciliation.
      const cash = isDocument(context.wheel.cash) ? context.wheel.cash : {};
      context.wheel.cash = { ...cash, confirmed: false };
      missing(
        state,
        'cash.accountReconciliation',
        '账户现金与全部Put义务需人核对；模型现金情景不等于券商确认。',
      );
    }
    return {
      symbol: input.symbol,
      accountId: input.accountId ?? null,
      snapshotId: context.account?.id ?? null,
      ...(context.accountWheel ? { accountWheel: safeDocument(context.accountWheel) } : {}),
      optionChain: await optionChain(input, 'PUT', state),
      analysis: wheelAnalysis(input.symbol, 'CSP', context.wheel, state),
      alternatives: [
        'DO_NOT_TRADE',
        'REVIEW_CASH_AND_EXISTING_OBLIGATIONS',
        'DRAFT_AFTER_COVERAGE_CHECKS',
      ],
    };
  }
  return { assessPosition, suggestCcRoll, suggestCsp };
}

export type PositionInputs =
  | { account: null; ledger: LedgerRead | null; wheel: null; accountWheel?: undefined }
  | {
      account: TaskAccountSnapshot | null;
      ledger: LedgerRead | null;
      wheel: TaskDocument;
      accountWheel?: WheelBrief;
    };
