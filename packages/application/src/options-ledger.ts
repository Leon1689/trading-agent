import {
  StockBasisInputSchema,
  StockBasisPreviewSchema,
  StockBasisSaveSchema,
  StockBasisResultSchema,
  type StockBasisInput,
  type StockBasisPreview,
} from '../../contracts/src/stock-basis.ts';
import { stockCost } from '../../domain/src/stock-cost.ts';
import { longOptionBook, longOptionNet } from '../../domain/src/long-options.ts';
import {
  LongOptionInputSchema,
  LongOptionContextSchema,
  LongOptionSaveSchema,
  LongOptionQuerySchema,
  LongOptionPreviewSchema,
  LongOptionResultSchema,
  LongOptionListSchema,
  type LongOptionInput,
  type LongOptionPreview,
  type LongOptionContext,
} from '../../contracts/src/long-options.ts';
import { requireFiniteJson } from '../../contracts/src/wire-json.ts';
import { symbolOf } from '../../domain/src/options-ledger.ts';
import { readLedgerSourceHistory } from './ledger-source-history.ts';
import {
  ledgerSourceKey,
  ledgerTradeSources,
  ledgerSourceAccountMismatch,
} from '../../domain/src/ledger-source.ts';
import { reviewedOptionOpen } from '../../domain/src/ledger-option-open.ts';
import {
  LedgerOptionOpenInputSchema,
  LedgerOptionOpenSaveSchema,
  LedgerOptionOpenQuerySchema,
  LedgerOptionOpenPreviewSchema,
  LedgerOptionOpenContextSchema,
  LedgerOptionOpenResultSchema,
} from '../../contracts/src/ledger-option-open.ts';
import type {
  LedgerOptionOpenInput,
  LedgerOptionOpenPreview,
  LedgerOptionOpenContext,
} from '../../contracts/src/ledger-option-open.ts';
import { reviewedOptionClose } from '../../domain/src/ledger-option-close.ts';
import {
  LedgerOptionCloseInputSchema,
  LedgerOptionCloseSaveSchema,
  LedgerOptionCloseQuerySchema,
  LedgerOptionClosePreviewSchema,
  LedgerOptionCloseContextSchema,
  LedgerOptionCloseResultSchema,
} from '../../contracts/src/ledger-option-close.ts';
import type {
  LedgerOptionCloseInput,
  LedgerOptionClosePreview,
  LedgerOptionCloseContext,
} from '../../contracts/src/ledger-option-close.ts';
import {
  LedgerCorrectionReversalQuerySchema,
  LedgerCorrectionReversalInputSchema,
  LedgerCorrectionReversalSaveSchema,
} from '../../contracts/src/ledger-correction-reversal.ts';
import type {
  LedgerCorrectionReversalContext,
  LedgerCorrectionReversalPreview,
  LedgerCorrectionReversalInput,
} from '../../contracts/src/ledger-correction-reversal.ts';
import {
  correctedLedgerState,
  reversedLedgerCorrection,
  ledgerCorrectionPatch,
  ledgerCorrectionTotals,
} from '../../domain/src/ledger-correction.ts';
import { reviewedDelivery, deliveryCash } from '../../domain/src/ledger-delivery.ts';
import {
  LedgerDeliveryInputSchema,
  LedgerDeliverySaveSchema,
  LedgerDeliveryContextInputSchema,
} from '../../contracts/src/ledger-delivery.ts';
import type {
  LedgerDeliveryInput,
  LedgerDeliveryPreview,
  LedgerDeliveryContext,
} from '../../contracts/src/ledger-delivery.ts';
import type { LedgerCorrectionRequest } from '../../domain/src/ledger-correction-types.ts';
import {
  LedgerCorrectionInputSchema,
  LedgerCorrectionSaveSchema,
  LedgerCorrectionContextInputSchema,
} from '../../contracts/src/ledger-correction.ts';
import type {
  LedgerCorrectionPreview,
  LedgerCorrectionContext,
} from '../../contracts/src/ledger-correction.ts';
import type { LedgerOpeningCoverage } from '../../domain/src/ledger-opening-coverage.ts';
import {
  OpeningCoverageInputSchema,
  OpeningCoverageSaveSchema,
} from '../../contracts/src/ledger-opening-editor.ts';
import type {
  OpeningCoverageInput,
  OpeningCoveragePreview,
} from '../../contracts/src/ledger-opening-editor.ts';
import { validOpeningCoverage } from '../../domain/src/ledger-opening-coverage.ts';
import { LedgerCommandSchema, LedgerCursorSchema } from '../../contracts/src/options-ledger.ts';
import type { LedgerCommand } from '../../contracts/src/options-ledger.ts';
import {
  LedgerError,
  fail,
  object,
  text,
  cents,
  importedCents,
  positionOf,
  tradeOf,
  previewAssignment,
  summarize,
  assertOpeningCoverage,
} from '../../domain/src/options-ledger.ts';
import type {
  LedgerState,
  LedgerDraft,
  LedgerEvent,
  LedgerDependencies,
  LedgerRepository,
} from '../../domain/src/options-ledger-types.ts';

/** Personal ledger use cases; no database, HTTP, model or broker dependency. */
export class OptionsLedger {
  protected readonly repository: LedgerRepository;
  protected readonly dependencies: LedgerDependencies;
  constructor(dependencies: LedgerDependencies) {
    this.dependencies = dependencies;
    this.repository = dependencies.repository;
  }
  read(): LedgerState {
    return this.repository.read();
  }
  view(): LedgerView {
    const state = this.read();
    return { ...state, ...summarize(state), history: this.repository.history() };
  }
  eventSource(): { sourceId: string; startsAfterRevision: number } {
    return this.repository.eventSource();
  }
  readEvents(input: unknown = {}): LedgerEvent[] {
    const parsed = LedgerCursorSchema.safeParse(input);
    if (!parsed.success) fail('账本事件游标或分页无效');
    return this.repository.readEvents(parsed.data);
  }
  close(): void {
    this.repository.close();
  }
  private stockBasisPreview(state: LedgerState, input: StockBasisInput): StockBasisPreview {
    if (input.revision !== state.revision)
      throw new LedgerError('账本版本已变化，需要重新核对。', 409);
    if (state.positions[input.symbol] || state.trades.some((t) => t.symbol === input.symbol))
      fail('该标的已有记录，请从现有账本进行核对或更正。');
    if (input.asOf > this.dependencies.now().slice(0, 10)) fail('不能用未来日期创建持仓基准。');
    const position = positionOf({
      ...input,
      openingCoverage: {
        throughDate: input.throughDate,
        sourceRef: input.sourceRef,
        scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE',
      },
    });
    assertOpeningCoverage(position, state.trades);
    const cost = stockCost(
      {
        currency: input.currency,
        shares: input.shares,
        nominalCost: input.nominalCost,
        optionCash: { netPremium: input.openingNetPremium },
      },
      'PERSONAL_LEDGER',
    );
    const source = this.eventSource().sourceId;
    return StockBasisPreviewSchema.parse({
      input,
      cost,
      digest: this.dependencies.hash(JSON.stringify({ state, input, source, cost })),
    });
  }
  previewStockBasis(input: unknown, signal?: AbortSignal): StockBasisPreview {
    signal?.throwIfAborted();
    return this.stockBasisPreview(this.read(), StockBasisInputSchema.parse(input));
  }
  saveStockBasis(
    input: unknown,
    signal?: AbortSignal,
  ): ReturnType<typeof StockBasisResultSchema.parse> {
    signal?.throwIfAborted();
    const parsed = StockBasisSaveSchema.parse(input);
    const result = StockBasisResultSchema.parse({
      symbol: parsed.symbol,
      revision: parsed.revision + 1,
      previewDigest: parsed.digest,
    });
    this.change({ action: 'applyStockBasis', ...parsed }, signal);
    return result;
  }
  longOptionContext(input: unknown, signal?: AbortSignal): LongOptionContext {
    signal?.throwIfAborted();
    const q = LongOptionQuerySchema.parse(input);
    const state = this.read();
    const rows = (state.longOptionEvents ?? []).filter((r) => r.symbol === q.symbol);
    const page = rows.slice(q.offset, q.offset + q.limit);
    return LongOptionContextSchema.parse({
      revision: state.revision,
      symbol: q.symbol,
      receipts: page,
      total: rows.length,
      nextOffset: q.offset + page.length < rows.length ? q.offset + page.length : null,
    });
  }
  private longOptionPreview(state: LedgerState, input: LongOptionInput): LongOptionPreview {
    if (input.revision !== state.revision)
      throw new LedgerError('账本版本已变化，请重新预览。', 409);
    if (input.asOf > this.dependencies.now().slice(0, 10)) fail('实际现金流不能使用未来日期。');
    this.requireUnusedLedgerSource(input);
    const { revision: _revision, bindingRevision: _binding, ...receipt } = input;
    const next = { ...state, longOptionEvents: [...(state.longOptionEvents ?? []), receipt] };
    if (next.longOptionEvents.length > 100000) fail('期权现金流超过账本上限。');
    const book = longOptionBook(next, fail);
    summarize(next);
    const value = {
      input,
      sourceId: this.eventSource().sourceId,
      before: ledgerCorrectionTotals(state, input.symbol),
      after: ledgerCorrectionTotals(next, input.symbol),
      contractsRemaining: book.remaining.get(receipt.contractRef),
      cash: {
        currency: 'USD',
        brokerBalanceChanged: false,
        netOptionCashCents: Number(longOptionNet(receipt)),
      },
    };
    return LongOptionPreviewSchema.parse({
      ...value,
      digest: this.dependencies.hash(JSON.stringify({ state, value })),
    });
  }
  previewLongOption(input: unknown, signal?: AbortSignal): LongOptionPreview {
    signal?.throwIfAborted();
    return this.longOptionPreview(this.read(), LongOptionInputSchema.parse(input));
  }
  saveLongOption(
    input: unknown,
    signal?: AbortSignal,
  ): ReturnType<typeof LongOptionResultSchema.parse> {
    signal?.throwIfAborted();
    const parsed = LongOptionSaveSchema.parse(input);
    const result = LongOptionResultSchema.parse({
      symbol: parsed.symbol,
      revision: parsed.revision + 1,
      previewDigest: parsed.digest,
      eventId: this.eventSource().sourceId + ':' + (parsed.revision + 1),
    });
    this.change({ action: 'applyLongOption', ...parsed }, signal);
    return result;
  }
  optionOpenContext(input: unknown, signal?: AbortSignal): LedgerOptionOpenContext {
    signal?.throwIfAborted();
    const query = LedgerOptionOpenQuerySchema.parse(input);
    const state = this.read();
    const rows = state.trades.filter((row) => row.symbol === query.symbol);
    const selected = rows.slice(query.offset, query.offset + query.limit);
    const coverage = state.positions[query.symbol]?.openingCoverage;
    return LedgerOptionOpenContextSchema.parse({
      symbol: query.symbol,
      revision: state.revision,
      openingCoverage: coverage
        ? { throughDate: coverage.throughDate, sourceRef: coverage.sourceRef }
        : null,
      trades: selected.map((row) => ({
        id: row.id,
        strategy: row.strategy,
        status: row.status,
        contracts: row.contracts,
        date: row.date,
        openEvidence: row.openEvidence ?? null,
      })),
      total: rows.length,
      nextOffset:
        query.offset + selected.length < rows.length ? query.offset + selected.length : null,
    });
  }
  private optionOpenPreview(
    state: LedgerState,
    input: LedgerOptionOpenInput,
  ): LedgerOptionOpenPreview {
    if (state.revision !== input.revision)
      throw new LedgerError('账本版本已变化，请重新预览。', 409);
    if (input.asOf > this.dependencies.now().slice(0, 10)) fail('不能把未来日期记为实际开仓。');
    this.requireUnusedLedgerSource(input);
    const sourceId = this.eventSource().sourceId;
    const tradeId =
      'open-' +
      this.dependencies
        .hash(JSON.stringify([sourceId, input.source.accountId, input.source.eventId]))
        .slice(0, 40);
    const next = reviewedOptionOpen(state, input, tradeId);
    summarize(next.state);
    const { state: _state, ...calculation } = next;
    const value = { input, sourceId, tradeId, ...calculation };
    return LedgerOptionOpenPreviewSchema.parse({
      ...value,
      digest: this.dependencies.hash(JSON.stringify({ state, value })),
    });
  }
  previewOptionOpen(input: unknown, signal?: AbortSignal): LedgerOptionOpenPreview {
    signal?.throwIfAborted();
    return this.optionOpenPreview(this.read(), LedgerOptionOpenInputSchema.parse(input));
  }
  saveOptionOpen(
    input: unknown,
    signal?: AbortSignal,
  ): ReturnType<typeof LedgerOptionOpenResultSchema.parse> {
    signal?.throwIfAborted();
    const parsed = LedgerOptionOpenSaveSchema.parse(input);
    const { digest, humanReviewed: _reviewed, actualOpeningConfirmed: _actual, ...facts } = parsed;
    const preview = this.optionOpenPreview(this.read(), LedgerOptionOpenInputSchema.parse(facts));
    const result = LedgerOptionOpenResultSchema.parse({
      symbol: parsed.symbol,
      tradeId: preview.tradeId,
      revision: parsed.revision + 1,
      eventId: `${preview.sourceId}:${parsed.revision + 1}`,
      previewDigest: digest,
    });
    this.change({ action: 'applyOptionOpen', ...parsed }, signal);
    return result;
  }
  optionCloseContext(input: unknown, signal?: AbortSignal): LedgerOptionCloseContext {
    signal?.throwIfAborted();
    const query = LedgerOptionCloseQuerySchema.parse(input);
    const state = this.read();
    const rows = state.trades.filter((row) => row.symbol === query.symbol);
    const selected = rows.slice(query.offset, query.offset + query.limit);
    return LedgerOptionCloseContextSchema.parse({
      symbol: query.symbol,
      revision: state.revision,
      trades: selected.map((row) => ({
        id: row.id,
        strategy: row.strategy,
        status: row.status,
        contracts: row.contracts,
        date: row.date,
        grossCents: row.grossCents,
        feesCents: row.feesCents,
        buybackCents: row.buybackCents,
        eligible:
          row.status === 'open' && !row.assignment && !row.closeEvidence && row.buybackCents === 0,
        closeEvidence: row.closeEvidence ?? null,
      })),
      total: rows.length,
      nextOffset:
        query.offset + selected.length < rows.length ? query.offset + selected.length : null,
    });
  }
  private requireUnusedLedgerSource(input: { source: LedgerOptionCloseInput['source'] }): void {
    if (
      readLedgerSourceHistory(this.repository, this.dependencies.hash).has(
        ledgerSourceKey(input.source),
      )
    )
      fail('此来源事件已在不可变历史中记录；撤销或更正不能当作新的重复入账。');
  }

  private optionClosePreview(
    state: LedgerState,
    input: LedgerOptionCloseInput,
  ): LedgerOptionClosePreview {
    if (state.revision !== input.revision)
      throw new LedgerError('账本版本已变化，请重新预览。', 409);
    if (input.asOf > this.dependencies.now().slice(0, 10)) fail('不能把未来日期记为实际平仓。');
    if (state.positions[input.symbol] && input.asOf < state.positions[input.symbol]!.asOf)
      fail('实际平仓日期早于当前持仓基准，请核对历史顺序。');
    this.requireUnusedLedgerSource(input);
    const sourceId = this.eventSource().sourceId;
    const splitId =
      'close-' +
      this.dependencies
        .hash(JSON.stringify([sourceId, input.source.accountId, input.source.eventId]))
        .slice(0, 40);
    const next = reviewedOptionClose(state, input, splitId);
    const position = next.state.positions[input.symbol];
    if (position) assertOpeningCoverage(position, next.state.trades);
    summarize(next.state);
    const { state: _state, ...calculation } = next;
    const value = { input, sourceId, ...calculation };
    return LedgerOptionClosePreviewSchema.parse({
      ...value,
      digest: this.dependencies.hash(JSON.stringify({ state, value })),
    });
  }
  previewOptionClose(input: unknown, signal?: AbortSignal): LedgerOptionClosePreview {
    signal?.throwIfAborted();
    return this.optionClosePreview(this.read(), LedgerOptionCloseInputSchema.parse(input));
  }
  saveOptionClose(
    input: unknown,
    signal?: AbortSignal,
  ): ReturnType<typeof LedgerOptionCloseResultSchema.parse> {
    signal?.throwIfAborted();
    const parsed = LedgerOptionCloseSaveSchema.parse(input);
    const preview = this.optionClosePreview(
      this.read(),
      LedgerOptionCloseInputSchema.parse({
        revision: parsed.revision,
        bindingRevision: parsed.bindingRevision,
        symbol: parsed.symbol,
        tradeId: parsed.tradeId,
        source: parsed.source,
        asOf: parsed.asOf,
        contracts: parsed.contracts,
        openingGrossCents: parsed.openingGrossCents,
        openingFeesCents: parsed.openingFeesCents,
        buybackCents: parsed.buybackCents,
        closingFeesCents: parsed.closingFeesCents,
      }),
    );
    // Validate the fixed response before writing; change rechecks the preview inside its own transaction.
    const result = LedgerOptionCloseResultSchema.parse({
      symbol: parsed.symbol,
      tradeId: parsed.tradeId,
      closedTradeId: preview.closedTradeId,
      revision: parsed.revision + 1,
      eventId: `${preview.sourceId}:${parsed.revision + 1}`,
      previewDigest: parsed.digest,
    });
    this.change({ action: 'applyOptionClose', ...parsed }, signal);
    return result;
  }
  deliveryContext(input: unknown, signal?: AbortSignal): LedgerDeliveryContext {
    signal?.throwIfAborted();
    const parsed = LedgerDeliveryContextInputSchema.safeParse(input);
    if (!parsed.success) fail('交割读取范围无效。');
    const { symbol, offset, limit } = parsed.data;
    const state = this.read();
    const rows = state.trades.filter((trade) => trade.symbol === symbol);
    const selected = rows.slice(offset, offset + limit);
    return {
      symbol,
      revision: state.revision,
      trades: selected.map((trade) => ({
        id: trade.id,
        strategy: trade.strategy,
        status: trade.status,
        contracts: trade.contracts,
        date: trade.date,
        deliverySource: trade.assignment?.deliveryEvidence ?? null,
        hasAssignment: !!trade.assignment,
      })),
      total: rows.length,
      nextOffset: offset + selected.length < rows.length ? offset + selected.length : null,
    };
  }
  private deliveryPreview(state: LedgerState, input: LedgerDeliveryInput): LedgerDeliveryPreview {
    if (state.revision !== input.revision)
      throw new LedgerError('账本版本已变化，请重新预览。', 409);
    if (input.asOf > this.dependencies.now().slice(0, 10))
      fail('不能把未来日期记为已经实际完成的交割。');
    if (state.positions[input.symbol] && input.asOf < state.positions[input.symbol]!.asOf)
      fail('交割日期早于当前持仓基准，请先核对历史顺序。');
    this.requireUnusedLedgerSource(input);
    const next = reviewedDelivery(state, input);
    const position = next.state.positions[input.symbol];
    if (!position) fail('交割后持仓缺失。');
    assertOpeningCoverage(position, next.state.trades);
    summarize(next.state);
    const { state: _state, ...calculation } = next;
    const value = { input, sourceId: this.eventSource().sourceId, ...calculation };
    return { ...value, digest: this.dependencies.hash(JSON.stringify({ state, value })) };
  }
  previewDelivery(input: unknown, signal?: AbortSignal): LedgerDeliveryPreview {
    signal?.throwIfAborted();
    const parsed = LedgerDeliveryInputSchema.safeParse(input);
    if (!parsed.success) fail('交割预览参数无效，请核对来源、单位和标准交割物。');
    return this.deliveryPreview(this.read(), parsed.data);
  }
  saveDelivery(
    input: unknown,
    signal?: AbortSignal,
  ): { symbol: string; tradeId: string; revision: number; eventId: string; previewDigest: string } {
    const parsed = LedgerDeliverySaveSchema.safeParse(input);
    if (!parsed.success) fail('请本人核对交割预览并确认交割确已完成。');
    const result = this.change({ action: 'applyDelivery', ...parsed.data }, signal);
    return {
      symbol: parsed.data.symbol,
      tradeId: parsed.data.tradeId,
      revision: result.revision,
      eventId: `${this.eventSource().sourceId}:${result.revision}`,
      previewDigest: parsed.data.digest,
    };
  }
  private openingPreview(state: LedgerState, input: OpeningCoverageInput): OpeningCoveragePreview {
    if (state.revision !== input.revision)
      throw new LedgerError('账本版本已变化，请重新预览。', 409);
    const position = state.positions[input.symbol];
    if (!position) throw new LedgerError('该标的没有已记录的账本持仓。', 404);
    if (!validOpeningCoverage(input.coverage, position.asOf))
      fail('期初覆盖日期/来源无效或晚于持仓日期。');
    this.checkCoverageTransition(position.openingCoverage, input.coverage);
    const proposed = { ...position, openingCoverage: input.coverage };
    assertOpeningCoverage(proposed, state.trades);
    longOptionBook({ ...state, positions: { ...state.positions, [input.symbol]: proposed } }, fail);
    const value = {
      symbol: input.symbol,
      revision: state.revision,
      before: position.openingCoverage ?? null,
      after: input.coverage,
      positionAsOf: position.asOf,
      unchanged: {
        shares: position.shares,
        nominalCostCents: position.nominalCostCents,
        openingNetCents: position.openingNetCents,
        tradeCount: state.trades.filter((t) => t.symbol === input.symbol).length,
      },
    };
    return { ...value, digest: this.dependencies.hash(JSON.stringify(value)) };
  }
  private checkCoverageTransition(
    before: OpeningCoverageInput['coverage'] | undefined,
    after: OpeningCoverageInput['coverage'] | undefined,
  ): void {
    if (before && (!after || after.throughDate < before.throughDate))
      fail(
        '不能缩短或移除已声明的期初范围；须先完整核对历史现金流和净额，不能借修改范围绕过去重。',
      );
  }
  previewOpeningCoverage(input: unknown, signal?: AbortSignal): OpeningCoveragePreview {
    signal?.throwIfAborted();
    const parsed = OpeningCoverageInputSchema.safeParse(input);
    if (!parsed.success) fail('期初范围预览参数无效。');
    return this.openingPreview(this.read(), parsed.data);
  }
  saveOpeningCoverage(
    input: unknown,
    signal?: AbortSignal,
  ): { symbol: string; revision: number; coverage: LedgerOpeningCoverage; changed: boolean } {
    const parsed = OpeningCoverageSaveSchema.safeParse(input);
    if (!parsed.success) fail('请核对期初范围预览并由本人确认。');
    const result = this.change({ action: 'setOpeningCoverage', ...parsed.data }, signal);
    const position = result.positions[parsed.data.symbol];
    if (!position?.openingCoverage) fail('保存后的期初范围不可用。');
    return {
      symbol: parsed.data.symbol,
      revision: result.revision,
      coverage: position.openingCoverage,
      changed: result.revision !== parsed.data.revision,
    };
  }
  correctionContext(input: unknown, signal?: AbortSignal): LedgerCorrectionContext {
    signal?.throwIfAborted();
    const query = LedgerCorrectionContextInputSchema.safeParse(input);
    if (!query.success) fail('更正读取范围无效。');
    const { symbol, offset, limit } = query.data;
    const state = this.read();
    const position = state.positions[symbol];
    const trades = state.trades.filter((row) => row.symbol === symbol);
    const selected = trades.slice(offset, offset + limit);
    return {
      symbol,
      revision: state.revision,
      position: position
        ? {
            shares: position.shares,
            nominalCostCents: position.nominalCostCents,
            openingNetCents: position.openingNetCents,
            asOf: position.asOf,
            note: position.note,
          }
        : null,
      trades: selected.map((row) => ({
        id: row.id,
        strategy: row.strategy,
        status: row.status,
        contracts: row.contracts,
        grossCents: row.grossCents,
        buybackCents: row.buybackCents,
        feesCents: row.feesCents,
        date: row.date,
        note: row.note,
      })),
      total: trades.length,
      nextOffset: offset + selected.length < trades.length ? offset + selected.length : null,
    };
  }
  private correctionPreview(
    state: LedgerState,
    input: LedgerCorrectionRequest,
  ): LedgerCorrectionPreview {
    if (state.revision !== input.revision)
      throw new LedgerError('账本版本已变化，请重新预览。', 409);
    const corrected = correctedLedgerState(state, input);
    const value = {
      input,
      sourceId: this.eventSource().sourceId,
      differences: corrected.differences,
      before: ledgerCorrectionTotals(state, input.symbol),
      after: ledgerCorrectionTotals(corrected.state, input.symbol),
    };
    // Bind the complete original state too, including metadata not displayed in the concise UI.
    return { ...value, digest: this.dependencies.hash(JSON.stringify({ value, state })) };
  }
  previewCorrection(input: unknown, signal?: AbortSignal): LedgerCorrectionPreview {
    signal?.throwIfAborted();
    const parsed = LedgerCorrectionInputSchema.safeParse(input);
    if (!parsed.success) fail('更正参数无效。');
    return this.correctionPreview(this.read(), parsed.data);
  }
  saveCorrection(
    input: unknown,
    signal?: AbortSignal,
  ): { symbol: string; revision: number; eventId: string; previewDigest: string } {
    const parsed = LedgerCorrectionSaveSchema.safeParse(input);
    if (!parsed.success) fail('请本人核对更正预览。');
    const result = this.change({ action: 'applyCorrection', ...parsed.data }, signal);
    return {
      symbol: parsed.data.symbol,
      revision: result.revision,
      eventId: `${this.eventSource().sourceId}:${result.revision}`,
      previewDigest: parsed.data.digest,
    };
  }
  private reversalCandidate(
    state: LedgerState,
    symbol: string,
  ): {
    original: NonNullable<LedgerCorrectionReversalContext['candidate']>;
    reversed: ReturnType<typeof reversedLedgerCorrection>;
  } | null {
    if (!state.revision) return null;
    const event = this.repository.readEvents({ after: state.revision - 1, limit: 1 })[0];
    if (!event || event.payload.action !== 'applyCorrection') return null;
    const source = this.eventSource();
    const audit = event.payload.correction;
    if (
      !audit ||
      event.revision !== state.revision ||
      event.payload.revision !== state.revision ||
      event.type !== 'ledger.state.changed' ||
      event.entityId !== source.sourceId ||
      event.sourceId !== source.sourceId ||
      event.eventId !== `${source.sourceId}:${state.revision}` ||
      event.payload.afterHash !== this.dependencies.hash(JSON.stringify(state))
    )
      throw new LedgerError('当前账本与原更正事件不一致。', 409);
    if (audit.symbol !== symbol) return null;
    const previous = this.repository.previous(state.revision);
    if (
      !previous ||
      previous.revision + 1 !== state.revision ||
      event.payload.beforeHash !== this.dependencies.hash(JSON.stringify(previous))
    )
      throw new LedgerError('更正前的固定状态不可核对。', 409);
    const originalInput = LedgerCorrectionInputSchema.parse({
      revision: previous.revision,
      symbol: audit.symbol,
      reason: audit.reason,
      sourceRef: audit.sourceRef,
      correction: ledgerCorrectionPatch(state, audit),
    });
    if (this.correctionPreview(previous, originalInput).digest !== audit.previewDigest)
      throw new LedgerError('原更正预览与审计信息不一致。', 409);
    const reversed = reversedLedgerCorrection(state, previous, audit);
    return {
      original: {
        eventId: event.eventId,
        revision: event.revision,
        createdAt: event.createdAt,
        correction: audit,
      },
      reversed,
    };
  }
  correctionReversalContext(input: unknown, signal?: AbortSignal): LedgerCorrectionReversalContext {
    signal?.throwIfAborted();
    const parsed = LedgerCorrectionReversalQuerySchema.safeParse(input);
    if (!parsed.success) fail('撤销更正读取范围无效。');
    const state = this.read();
    return {
      symbol: parsed.data.symbol,
      revision: state.revision,
      limitation: 'LATEST_LEDGER_CHANGE_ONLY',
      candidate: this.reversalCandidate(state, parsed.data.symbol)?.original ?? null,
    };
  }
  private reversalPreview(
    state: LedgerState,
    input: LedgerCorrectionReversalInput,
  ): LedgerCorrectionReversalPreview {
    if (state.revision !== input.revision)
      throw new LedgerError('账本版本已变化，请重新预览。', 409);
    const candidate = this.reversalCandidate(state, input.symbol);
    if (!candidate || candidate.original.eventId !== input.sourceEventId)
      throw new LedgerError('仅可撤销当前账本最新的更正；后续修改须另行核对。', 409);
    const value = {
      input,
      sourceId: this.eventSource().sourceId,
      original: candidate.original,
      differences: candidate.reversed.differences,
      before: ledgerCorrectionTotals(state, input.symbol),
      after: ledgerCorrectionTotals(candidate.reversed.state, input.symbol),
    };
    return { ...value, digest: this.dependencies.hash(JSON.stringify({ state, value })) };
  }
  previewCorrectionReversal(input: unknown, signal?: AbortSignal): LedgerCorrectionReversalPreview {
    signal?.throwIfAborted();
    const parsed = LedgerCorrectionReversalInputSchema.safeParse(input);
    if (!parsed.success) fail('撤销更正参数无效。');
    return this.reversalPreview(this.read(), parsed.data);
  }
  saveCorrectionReversal(
    input: unknown,
    signal?: AbortSignal,
  ): {
    symbol: string;
    revision: number;
    eventId: string;
    reversedEventId: string;
    previewDigest: string;
  } {
    const parsed = LedgerCorrectionReversalSaveSchema.safeParse(input);
    if (!parsed.success) fail('请本人核对撤销更正预览。');
    this.change({ action: 'reverseCorrection', ...parsed.data }, signal);
    // Report this committed revision, even if another process changes the ledger before view() returns.
    const committedRevision = parsed.data.revision + 1;
    return {
      symbol: parsed.data.symbol,
      revision: committedRevision,
      eventId: `${this.eventSource().sourceId}:${committedRevision}`,
      reversedEventId: parsed.data.sourceEventId,
      previewDigest: parsed.data.digest,
    };
  }
  change(input: unknown, signal?: AbortSignal): LedgerView {
    signal?.throwIfAborted();
    const parsed = LedgerCommandSchema.safeParse(input);
    if (!parsed.success) {
      if (
        object(input) &&
        input.action === 'saveTrade' &&
        object(input.data) &&
        ('openEvidence' in input.data ||
          'closeEvidence' in input.data ||
          'assignment' in input.data)
      )
        fail('实际开平仓或交割证据须通过专用预览或人工更正流程处理。');
      fail('账本命令格式或版本无效，请刷新后重试');
    }
    const command = parsed.data;
    this.repository.transaction(() => {
      const state = this.read();
      if (state.revision !== command.revision)
        throw new LedgerError('账本已更新，请刷新后重新确认本次操作', 409);
      const before = JSON.stringify(state);
      this.apply(state, command);
      // Validate retained metadata too, after domain validation can report a specific missing amount.
      try {
        requireFiniteJson(command);
      } catch {
        fail('账本包含非有限数值或嵌套层级过多');
      }
      signal?.throwIfAborted();
      if (JSON.stringify(state) === before) return;
      // Validate aggregate cent precision before any state/history/event write.
      summarize(state);
      state.revision++;
      const after = JSON.stringify(state);
      const source = this.eventSource();
      const deliveryTrade =
        command.action === 'applyDelivery'
          ? state.trades.find((trade) => trade.id === command.tradeId)
          : null;
      if (command.action === 'applyDelivery' && !deliveryTrade?.assignment)
        fail('交割审计记录缺失。');
      const event: LedgerEvent = {
        schemaVersion: 1,
        eventId: `${source.sourceId}:${state.revision}`,
        sourceId: source.sourceId,
        revision: state.revision,
        createdAt: this.dependencies.now(),
        type:
          command.action === 'propose'
            ? 'ledger.proposal.created'
            : command.action === 'approve'
              ? 'ledger.proposal.confirmed'
              : 'ledger.state.changed',
        entityId:
          command.action === 'propose'
            ? command.data.requestId
            : command.action === 'approve' || command.action === 'reject'
              ? command.id
              : source.sourceId,
        payload: {
          action: command.action,
          revision: state.revision,
          beforeHash: this.dependencies.hash(before),
          afterHash: this.dependencies.hash(after),
          requiresRefresh: true,
          ...(command.action === 'applyLongOption'
            ? {
                longOption: {
                  symbol: command.symbol,
                  side: command.side,
                  source: command.source,
                  previewDigest: command.digest,
                  netOptionCashCents: Number(longOptionNet(command)),
                },
              }
            : {}),
          ...(command.action === 'applyOptionOpen'
            ? {
                optionOpen: {
                  symbol: command.symbol,
                  tradeId: state.trades.find(
                    (row) =>
                      row.openEvidence?.source.accountId === command.source.accountId &&
                      row.openEvidence.source.eventId === command.source.eventId,
                  )!.id,
                  source: command.source,
                  relatedTradeId: command.relatedTradeId,
                  previewDigest: command.digest,
                  netOptionCashCents: command.grossCents - command.feesCents,
                },
              }
            : {}),
          ...(command.action === 'applyOptionClose'
            ? {
                optionClose: {
                  symbol: command.symbol,
                  tradeId: command.tradeId,
                  closedTradeId: state.trades.find(
                    (row) =>
                      row.closeEvidence?.source.accountId === command.source.accountId &&
                      row.closeEvidence.source.eventId === command.source.eventId,
                  )!.id,
                  source: command.source,
                  previewDigest: command.digest,
                  netOptionCashCents: 0 - (command.buybackCents + command.closingFeesCents),
                },
              }
            : {}),
          ...(command.action === 'applyDelivery'
            ? {
                delivery: {
                  symbol: command.symbol,
                  tradeId: command.tradeId,
                  source: command.source,
                  previewDigest: command.digest,
                  netStockCashCents: deliveryCash(
                    deliveryTrade!.strategy,
                    deliveryTrade!.assignment!,
                  ).netStockCashCents,
                },
              }
            : {}),
          ...(command.action === 'reverseCorrection'
            ? {
                correctionReversal: {
                  symbol: command.symbol,
                  reversedEventId: command.sourceEventId,
                  reason: command.reason,
                  sourceRef: command.sourceRef,
                  previewDigest: command.digest,
                },
              }
            : {}),
          ...(command.action === 'applyCorrection'
            ? {
                correction: {
                  kind: command.correction.kind,
                  symbol: command.symbol,
                  tradeId:
                    command.correction.kind === 'OPTION_CASH_FLOW'
                      ? command.correction.tradeId
                      : null,
                  reason: command.reason,
                  sourceRef: command.sourceRef,
                  previewDigest: command.digest,
                },
              }
            : {}),
        },
      };
      this.repository.commit(state, before, after, command.action, event);
    });
    return this.view();
  }
  apply(state: LedgerState, command: LedgerCommand | LedgerDraft): void {
    switch (command.action) {
      case 'applyStockBasis': {
        const {
          action: _action,
          digest,
          humanReviewed: _reviewed,
          coverageConfirmed: _coverage,
          ...facts
        } = command;
        const { input, digest: expected } = this.stockBasisPreview(
          state,
          StockBasisInputSchema.parse(facts),
        );
        if (expected !== digest) throw new LedgerError('持仓基准预览已变化。', 409);
        state.positions[input.symbol] = positionOf({
          ...input,
          openingCoverage: {
            throughDate: input.throughDate,
            sourceRef: input.sourceRef,
            scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE',
          },
        });
        break;
      }
      case 'applyLongOption': {
        const {
          action: _action,
          digest,
          humanReviewed: _reviewed,
          actualReceiptConfirmed: _confirmed,
          ...facts
        } = command;
        const preview = this.longOptionPreview(state, LongOptionInputSchema.parse(facts));
        if (preview.digest !== digest)
          throw new LedgerError('期权收支预览已变化，请重新核对。', 409);
        const { revision: _revision, bindingRevision: _binding, ...receipt } = preview.input;
        state.longOptionEvents = [...(state.longOptionEvents ?? []), receipt];
        break;
      }
      case 'applyOptionOpen': {
        const {
          action: _action,
          digest,
          humanReviewed: _reviewed,
          actualOpeningConfirmed: _actual,
          ...facts
        } = command;
        const input = LedgerOptionOpenInputSchema.parse(facts);
        const preview = this.optionOpenPreview(state, input);
        if (preview.digest !== digest)
          throw new LedgerError('开仓预览或原账本已变化，请重新核对。', 409);
        state.trades = reviewedOptionOpen(state, input, preview.tradeId).state.trades;
        break;
      }
      case 'applyOptionClose': {
        const input = LedgerOptionCloseInputSchema.parse({
          revision: command.revision,
          bindingRevision: command.bindingRevision,
          symbol: command.symbol,
          tradeId: command.tradeId,
          source: command.source,
          asOf: command.asOf,
          contracts: command.contracts,
          openingGrossCents: command.openingGrossCents,
          openingFeesCents: command.openingFeesCents,
          buybackCents: command.buybackCents,
          closingFeesCents: command.closingFeesCents,
        });
        const preview = this.optionClosePreview(state, input);
        if (preview.digest !== command.digest)
          throw new LedgerError('平仓预览或原账本已变化，请重新核对。', 409);
        state.trades = reviewedOptionClose(state, input, preview.closedTradeId).state.trades;
        break;
      }
      case 'applyDelivery': {
        const input = LedgerDeliveryInputSchema.parse({
          revision: command.revision,
          bindingRevision: command.bindingRevision,
          symbol: command.symbol,
          tradeId: command.tradeId,
          source: command.source,
          asOf: command.asOf,
          strikeCents: command.strikeCents,
          stockFeesCents: command.stockFeesCents,
          assignedNominalCostCents: command.assignedNominalCostCents,
          multiplier: command.multiplier,
          standardDeliverableVerified: command.standardDeliverableVerified,
        });
        const preview = this.deliveryPreview(state, input);
        if (preview.digest !== command.digest)
          throw new LedgerError('交割预览或原账本已变化，请重新核对。', 409);
        const next = reviewedDelivery(state, input).state;
        state.positions = next.positions;
        state.trades = next.trades;
        break;
      }
      case 'reverseCorrection': {
        const input = LedgerCorrectionReversalInputSchema.parse({
          revision: command.revision,
          symbol: command.symbol,
          sourceEventId: command.sourceEventId,
          reason: command.reason,
          sourceRef: command.sourceRef,
        });
        const preview = this.reversalPreview(state, input);
        if (preview.digest !== command.digest)
          throw new LedgerError('撤销内容或原事件已变化，请重新预览。', 409);
        const next = this.reversalCandidate(state, input.symbol)?.reversed.state;
        if (!next) throw new LedgerError('原更正不再可撤销。', 409);
        state.positions = next.positions;
        state.trades = next.trades;
        break;
      }
      case 'applyCorrection': {
        const input = LedgerCorrectionInputSchema.parse({
          revision: command.revision,
          symbol: command.symbol,
          reason: command.reason,
          sourceRef: command.sourceRef,
          correction: command.correction,
        });
        const preview = this.correctionPreview(state, input);
        if (preview.digest !== command.digest)
          throw new LedgerError('更正内容或原账本已变化，请重新预览。', 409);
        const next = correctedLedgerState(state, input).state;
        state.positions = next.positions;
        state.trades = next.trades;
        break;
      }
      case 'setOpeningCoverage': {
        const preview = this.openingPreview(state, command);
        if (preview.digest !== command.digest)
          throw new LedgerError('预览内容或账本已变化，请重新预览。', 409);
        const position = state.positions[command.symbol];
        if (!position) fail('账本持仓不存在。');
        position.openingCoverage = structuredClone(command.coverage);
        break;
      }
      case 'savePosition': {
        const p = positionOf(command.data);
        const prior = state.positions[p.symbol];
        if (p.openingCoverage === undefined && prior?.openingCoverage)
          p.openingCoverage = prior.openingCoverage;
        this.checkCoverageTransition(prior?.openingCoverage, p.openingCoverage);
        assertOpeningCoverage(p, state.trades);
        state.positions[p.symbol] = p;
        break;
      }
      case 'saveTrade': {
        const t = tradeOf(command.data, this.dependencies.id);
        const i = state.trades.findIndex((x) => x.id === t.id);
        const old = state.trades[i];
        if (old?.openEvidence) {
          if (
            [
              'symbol',
              'strategy',
              'status',
              'contracts',
              'grossCents',
              'buybackCents',
              'feesCents',
              'date',
            ].some((key) => Reflect.get(t, key) !== Reflect.get(old, key))
          )
            fail('已登记实际开仓的交易须通过人工更正、买回或交割流程处理。');
          t.openEvidence = structuredClone(old.openEvidence);
        } else if (t.openEvidence) fail('请通过实际开仓的专用预览与确认流程记录来源。');
        if (old?.closeEvidence) {
          if (
            t.symbol !== old.symbol ||
            t.strategy !== old.strategy ||
            t.status !== old.status ||
            t.contracts !== old.contracts ||
            t.grossCents !== old.grossCents ||
            t.buybackCents !== old.buybackCents ||
            t.feesCents !== old.feesCents ||
            t.date !== old.date
          )
            fail('已登记实际平仓的交易须通过人工更正流程处理。');
          t.closeEvidence = structuredClone(old.closeEvidence);
        } else if (t.closeEvidence) fail('请通过实际买回的专用预览与确认流程记录来源。');
        if (old?.assignment) {
          if (
            t.symbol !== old.symbol ||
            t.strategy !== old.strategy ||
            t.contracts !== old.contracts ||
            t.status !== 'assigned'
          )
            fail('已处理行权的交易不能修改标的、策略、数量或状态；请撤销行权后重录');
          t.assignment = old.assignment;
        } else if (t.assignment) fail('请通过行权处理生成交割记录');
        const position = state.positions[t.symbol];
        if (position)
          assertOpeningCoverage(position, [...state.trades.filter((row) => row.id !== t.id), t]);
        if (i >= 0) state.trades[i] = t;
        else state.trades.push(t);
        break;
      }
      case 'assign': {
        const preview = previewAssignment(state, command.data);
        assertOpeningCoverage(preview.position, state.trades);
        state.positions[preview.symbol] = preview.position;
        const t = state.trades.find((t) => t.id === preview.tradeId);
        if (!t) fail('交易不存在');
        t.status = 'assigned';
        t.assignment = preview.record;
        break;
      }
      case 'removeTrade': {
        if (!state.trades.some((t) => t.id === command.id)) fail('交易不存在');
        if (state.trades.find((t) => t.id === command.id)?.assignment)
          fail('此交易已联动调整持仓，请通过撤销恢复行权记录');
        state.trades = state.trades.filter((t) => t.id !== command.id);
        break;
      }
      case 'propose': {
        const p = command.data;

        this.apply(structuredClone(state), { action: p.action, data: p.data });
        const id = text(p.requestId, 120);
        if (!id) fail('草稿需要唯一 requestId');
        const existing = state.proposals.find((x) => x.id === id);
        if (existing) {
          if (
            JSON.stringify(existing.command) !== JSON.stringify({ action: p.action, data: p.data })
          )
            fail('相同草稿编号对应不同内容');
          return;
        }
        state.proposals.push({
          id,
          status: 'pending',
          command: { action: p.action, data: p.data },
          date: this.dependencies.now(),
          baseRevision: state.revision,
        });
        break;
      }
      case 'approve': {
        const p = state.proposals.find((x) => x.id === command.id && x.status === 'pending');
        if (!p) fail('草稿不存在或已经处理');
        const intervening = this.repository.actionsAfter(p.baseRevision);
        if (intervening.some((x) => !['propose', 'reject'].includes(x)))
          throw new LedgerError('草稿产生后账本已修改，请拒绝旧草稿并重新生成', 409);
        if (!LedgerCommandSchema.safeParse({ ...p.command, revision: state.revision }).success)
          fail('旧草稿字段无效，请保留原记录并重新核对');
        this.apply(state, p.command);
        p.status = 'approved';
        break;
      }
      case 'reject': {
        const p = state.proposals.find((x) => x.id === command.id && x.status === 'pending');
        if (!p) fail('草稿不存在或已经处理');
        p.status = 'rejected';
        break;
      }
      case 'import':
        this.merge(state, command.data);
        break;
      case 'undo': {
        const previous = this.repository.previous(state.revision);
        if (!previous) fail('暂无可撤销修改');
        state.positions = previous.positions;
        state.trades = previous.trades;
        state.proposals = previous.proposals;
        if (previous.longOptionEvents) state.longOptionEvents = previous.longOptionEvents;
        else delete state.longOptionEvents;
        break;
      }
      default:
        fail('不支持的操作');
    }
  }
  merge(state: LedgerState, incoming: unknown): void {
    if (!object(incoming) || !object(incoming.positions) || !Array.isArray(incoming.trades))
      fail('请选择账本导出的 JSON 文件');
    if (incoming.version !== undefined && incoming.version !== 2) fail('不支持此账本版本');
    if (incoming.trades.length > 100000 || Object.keys(incoming.positions).length > 10000)
      fail('导入文件过大');
    const modern = incoming.version === 2;
    for (const [symbol, value] of Object.entries(incoming.positions)) {
      if (!object(value)) fail('持仓格式错误');
      if (value.symbol !== undefined && symbolOf(value.symbol) !== symbolOf(symbol))
        fail('导入持仓标的与索引不一致');
      if (
        modern
          ? 'nominalCost' in value || 'openingNetPremium' in value
          : 'nominalCostCents' in value || 'openingNetCents' in value
      )
        fail('导入账本的持仓金额单位与版本不一致');
      const p = positionOf(
        modern
          ? {
              symbol,
              shares: value.shares,
              nominalCost: importedCents(value.nominalCostCents, '名义总成本分'),
              openingNetPremium: importedCents(value.openingNetCents, '期初净权利金分'),
              ...(value.openingCoverage !== undefined
                ? { openingCoverage: value.openingCoverage }
                : {}),
              asOf: value.asOf,
              note: value.note,
            }
          : {
              symbol,
              shares: value.shares,
              nominalCost: value.nominalCost,
              openingNetPremium: value.openingNetPremium,
              asOf: this.dependencies.now().slice(0, 10),
              note: '从旧账本导入；请核对持仓日期与数量',
            },
      );
      const old = state.positions[p.symbol];
      // Legacy imports may run on different dates: compare accounting fields only.
      if (
        old &&
        (old.shares !== p.shares ||
          old.nominalCostCents !== p.nominalCostCents ||
          old.openingNetCents !== p.openingNetCents ||
          old.openingCoverage?.throughDate !== p.openingCoverage?.throughDate ||
          old.openingCoverage?.scope !== p.openingCoverage?.scope ||
          old.openingCoverage?.sourceRef !== p.openingCoverage?.sourceRef)
      )
        fail(`持仓 ${p.symbol} 与现有账本冲突；未导入，请先核对`);
      if (!old) state.positions[p.symbol] = p;
    }
    let historicalSources: Set<string> | undefined;
    const currentSources = new Set(
      state.trades.flatMap((row) => ledgerTradeSources(row).map(ledgerSourceKey)),
    );
    for (const entry of state.longOptionEvents ?? [])
      currentSources.add(ledgerSourceKey(entry.source));
    for (const source of incoming.trades) {
      if (!object(source)) fail('交易格式错误');
      if (
        modern
          ? 'openPremium' in source || 'buybackCost' in source || 'fees' in source
          : 'grossCents' in source || 'buybackCents' in source || 'feesCents' in source
      )
        fail('导入账本的交易金额单位与版本不一致');
      const value: Record<string, unknown> = modern
        ? {
            ...source,
            openPremium: importedCents(source.grossCents, 'grossCents'),
            buybackCost: importedCents(source.buybackCents, 'buybackCents'),
            fees: importedCents(source.feesCents, 'feesCents'),
          }
        : {
            ...source,
            status: source.status ?? 'closed',
            note: `${source.note ?? ''}${source.status ? '' : ' [旧账本未记录状态，请核对]'}`.trim(),
          };
      const fingerprint = this.dependencies.hash(
        JSON.stringify([
          value.symbol,
          value.strategy,
          value.date,
          value.openPremium,
          value.buybackCost,
          value.fees,
          value.contracts,
          value.note,
        ]),
      );
      const t = tradeOf(
        { ...value, id: value.id ?? `import-${fingerprint}` },
        this.dependencies.id,
      );
      if (
        !modern &&
        source.realizedPnl !== undefined &&
        cents(source.realizedPnl, '旧账本净收益', true) !==
          t.grossCents - t.buybackCents - t.feesCents
      )
        fail('旧账本净收益与现金流不一致，未导入');
      const old = state.trades.find((x) => x.id === t.id);
      if (old && JSON.stringify(old) !== JSON.stringify(t))
        fail(`交易 ${t.id} 与现有记录冲突，未导入`);
      if (!old) {
        for (const receipt of ledgerTradeSources(t)) {
          historicalSources ??= readLedgerSourceHistory(this.repository, this.dependencies.hash);
          const key = ledgerSourceKey(receipt);
          if (currentSources.has(key) || historicalSources.has(key))
            fail('导入来源事件已记录；撤销、删除或更换交易编号不能重复入账。');
          if (
            ledgerSourceAccountMismatch(state, t.symbol, receipt.accountId) ||
            ledgerTradeSources(t).some((other) => other.accountId !== receipt.accountId)
          )
            fail('导入来源账户与同标的已有事实不一致。');
          currentSources.add(key);
        }
        state.trades.push(t);
      }
    }
    if (incoming.longOptionEvents !== undefined) {
      const check = LongOptionListSchema.safeParse(incoming.longOptionEvents);
      if (!modern || !check.success) fail('期权收支须为有效的 v2 账本导出明细。');
      const existing = new Map(
        (state.longOptionEvents ?? []).map((q) => [ledgerSourceKey(q.source), q]),
      );
      const batch = new Set<string>();
      for (const receipt of check.data) {
        const key = ledgerSourceKey(receipt.source);
        if (batch.has(key)) fail('导入文件包含重复期权收支。');
        batch.add(key);
        const old = existing.get(key);
        if (old) {
          if (JSON.stringify(old) !== JSON.stringify(receipt)) fail('同一期权收支来源存在冲突。');
          continue;
        }
        historicalSources ??= readLedgerSourceHistory(this.repository, this.dependencies.hash);
        if (
          receipt.asOf > this.dependencies.now().slice(0, 10) ||
          currentSources.has(key) ||
          historicalSources.has(key)
        )
          fail('期权收支日期无效或来源已计入。');
        (state.longOptionEvents ??= []).push(receipt);
        currentSources.add(key);
      }
      if ((state.longOptionEvents?.length ?? 0) > 100000) fail('期权收支超过账本上限。');
      longOptionBook(state, fail);
    }
    for (const position of Object.values(state.positions))
      assertOpeningCoverage(position, state.trades);
  }
}

export type LedgerView = LedgerState &
  ReturnType<typeof summarize> & { history: ReturnType<LedgerRepository['history']> };
