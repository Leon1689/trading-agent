import type { OptionsLedger } from './options-ledger.ts';
import type { LedgerAccountBinding } from '../../domain/src/ledger-bindings.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { LedgerError } from '../../domain/src/options-ledger.ts';
import {
  LedgerOptionCloseContextSchema,
  LedgerOptionClosePreviewSchema,
  LedgerOptionCloseResultSchema,
} from '../../contracts/src/ledger-option-close.ts';
import type {
  LedgerOptionCloseReadRequestSchema,
  LedgerOptionClosePreviewRequestSchema,
  LedgerOptionCloseSaveRequestSchema,
} from '../../contracts/src/ledger-option-close.ts';
export interface OptionCloseHumanContext {
  authority: 'HUMAN_UI';
  signal?: AbortSignal;
}
export interface LedgerOptionClosePorts {
  ledger: Pick<OptionsLedger, 'optionCloseContext' | 'previewOptionClose' | 'saveOptionClose'>;
  binding(symbol: string): LedgerAccountBinding | null;
  allowedAccountIds(): readonly string[];
  withBindingLock<T>(work: () => T): T;
}
export class HumanLedgerOptionCloseService {
  private readonly ports: LedgerOptionClosePorts;
  constructor(ports: LedgerOptionClosePorts) {
    this.ports = ports;
  }
  private check(
    input: {
      accountId: string;
      expectedBindingRevision: number;
      allowedScopes: readonly string[];
      input: { symbol: string };
    },
    context: OptionCloseHumanContext,
  ): LedgerAccountBinding {
    context.signal?.throwIfAborted();
    if (
      context.authority !== 'HUMAN_UI' ||
      !input.allowedScopes.includes('ledger') ||
      !input.allowedScopes.includes('broker')
    )
      throw new TradingError('SCOPE_DENIED', '需本人单独允许账本与账户归属核对。', 403);
    const binding = this.ports.binding(input.input.symbol);
    if (
      !binding ||
      binding.status !== 'BOUND' ||
      binding.symbol !== input.input.symbol ||
      binding.authority !== 'HUMAN_UI' ||
      binding.currency !== 'USD' ||
      binding.accountId !== input.accountId ||
      binding.revision !== input.expectedBindingRevision ||
      !this.ports.allowedAccountIds().includes(input.accountId)
    )
      throw new TradingError(
        'LEDGER_OPTION_CLOSE_BINDING',
        '账本账户归属或币种已改变，请重新核对。',
        409,
      );
    return binding;
  }
  private call<T>(work: () => T): T {
    try {
      return this.ports.withBindingLock(work);
    } catch (error) {
      if (error instanceof LedgerError)
        throw new TradingError(
          error.status === 409 ? 'LEDGER_OPTION_CLOSE_CONFLICT' : 'LEDGER_OPTION_CLOSE_BLOCKED',
          '实际平仓未保存，请核对原版本、日期、事件来源、张数、旧现金分配和新支出。',
          error.status,
        );
      throw error;
    }
  }
  context(
    input: ReturnType<typeof LedgerOptionCloseReadRequestSchema.parse>,
    context: OptionCloseHumanContext,
  ): ReturnType<typeof LedgerOptionCloseContextSchema.parse> {
    return this.call(() => {
      const binding = this.check(input, context);
      const result = LedgerOptionCloseContextSchema.parse(
        this.ports.ledger.optionCloseContext(input.input, context.signal),
      );
      if (binding.ledgerRevision !== result.revision)
        throw new TradingError(
          'LEDGER_OPTION_CLOSE_BINDING',
          '账本已改变，请重新核对账户归属。',
          409,
        );
      return result;
    });
  }
  preview(
    input: ReturnType<typeof LedgerOptionClosePreviewRequestSchema.parse>,
    context: OptionCloseHumanContext,
  ): ReturnType<typeof LedgerOptionClosePreviewSchema.parse> {
    return this.call(() => {
      const binding = this.check(input, context);
      if (
        binding.ledgerRevision !== input.input.revision ||
        binding.revision !== input.input.bindingRevision ||
        input.input.source.accountId !== input.accountId
      )
        throw new TradingError('LEDGER_OPTION_CLOSE_BINDING', '来源账户或账本版本不符。', 409);
      return LedgerOptionClosePreviewSchema.parse(
        this.ports.ledger.previewOptionClose(input.input, context.signal),
      );
    });
  }
  save(
    input: ReturnType<typeof LedgerOptionCloseSaveRequestSchema.parse>,
    context: OptionCloseHumanContext,
  ): ReturnType<typeof LedgerOptionCloseResultSchema.parse> {
    return this.call(() => {
      const binding = this.check(input, context);
      if (
        binding.ledgerRevision !== input.input.revision ||
        binding.revision !== input.input.bindingRevision ||
        input.input.source.accountId !== input.accountId
      )
        throw new TradingError('LEDGER_OPTION_CLOSE_BINDING', '来源账户或账本版本不符。', 409);
      // Hold the binding database lock while the ledger commits its own state/history/outbox.
      // No writes occur in this outer database; delivery evidence is atomic in the ledger.
      return LedgerOptionCloseResultSchema.parse(
        this.ports.ledger.saveOptionClose(input.input, context.signal),
      );
    });
  }
}
