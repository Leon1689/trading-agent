import type { OptionsLedger } from './options-ledger.ts';
import type { LedgerAccountBinding } from '../../domain/src/ledger-bindings.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { LedgerError } from '../../domain/src/options-ledger.ts';
import {
  LedgerOptionOpenContextSchema,
  LedgerOptionOpenPreviewSchema,
  LedgerOptionOpenResultSchema,
} from '../../contracts/src/ledger-option-open.ts';
import type {
  LedgerOptionOpenReadRequestSchema,
  LedgerOptionOpenPreviewRequestSchema,
  LedgerOptionOpenSaveRequestSchema,
} from '../../contracts/src/ledger-option-open.ts';
export interface OptionOpenHumanContext {
  authority: 'HUMAN_UI';
  signal?: AbortSignal;
}
export interface LedgerOptionOpenPorts {
  ledger: Pick<OptionsLedger, 'optionOpenContext' | 'previewOptionOpen' | 'saveOptionOpen'>;
  binding(symbol: string): LedgerAccountBinding | null;
  allowedAccountIds(): readonly string[];
  withBindingLock<T>(work: () => T): T;
}
export class HumanLedgerOptionOpenService {
  private readonly ports: LedgerOptionOpenPorts;
  constructor(ports: LedgerOptionOpenPorts) {
    this.ports = ports;
  }
  private check(
    input: {
      accountId: string;
      expectedBindingRevision: number;
      allowedScopes: readonly string[];
      input: { symbol: string };
    },
    context: OptionOpenHumanContext,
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
        'LEDGER_OPTION_OPEN_BINDING',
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
          error.status === 409 ? 'LEDGER_OPTION_OPEN_CONFLICT' : 'LEDGER_OPTION_OPEN_BLOCKED',
          '实际开仓未保存，请核对原版本、期初范围、日期、事件来源、张数和收入费用。',
          error.status,
        );
      throw error;
    }
  }
  context(
    input: ReturnType<typeof LedgerOptionOpenReadRequestSchema.parse>,
    context: OptionOpenHumanContext,
  ): ReturnType<typeof LedgerOptionOpenContextSchema.parse> {
    return this.call(() => {
      const binding = this.check(input, context);
      const result = LedgerOptionOpenContextSchema.parse(
        this.ports.ledger.optionOpenContext(input.input, context.signal),
      );
      if (binding.ledgerRevision !== result.revision)
        throw new TradingError(
          'LEDGER_OPTION_OPEN_BINDING',
          '账本已改变，请重新核对账户归属。',
          409,
        );
      return result;
    });
  }
  preview(
    input: ReturnType<typeof LedgerOptionOpenPreviewRequestSchema.parse>,
    context: OptionOpenHumanContext,
  ): ReturnType<typeof LedgerOptionOpenPreviewSchema.parse> {
    return this.call(() => {
      const binding = this.check(input, context);
      if (
        binding.ledgerRevision !== input.input.revision ||
        binding.revision !== input.input.bindingRevision ||
        input.input.source.accountId !== input.accountId
      )
        throw new TradingError('LEDGER_OPTION_OPEN_BINDING', '来源账户或账本版本不符。', 409);
      return LedgerOptionOpenPreviewSchema.parse(
        this.ports.ledger.previewOptionOpen(input.input, context.signal),
      );
    });
  }
  save(
    input: ReturnType<typeof LedgerOptionOpenSaveRequestSchema.parse>,
    context: OptionOpenHumanContext,
  ): ReturnType<typeof LedgerOptionOpenResultSchema.parse> {
    return this.call(() => {
      const binding = this.check(input, context);
      if (
        binding.ledgerRevision !== input.input.revision ||
        binding.revision !== input.input.bindingRevision ||
        input.input.source.accountId !== input.accountId
      )
        throw new TradingError('LEDGER_OPTION_OPEN_BINDING', '来源账户或账本版本不符。', 409);
      // Hold the binding database lock while the ledger commits its own state/history/outbox.
      // No writes occur in this outer database; opening evidence is atomic in the ledger.
      return LedgerOptionOpenResultSchema.parse(
        this.ports.ledger.saveOptionOpen(input.input, context.signal),
      );
    });
  }
}
