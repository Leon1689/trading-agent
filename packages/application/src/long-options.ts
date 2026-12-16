import type { OptionsLedger } from './options-ledger.ts';
import type { LedgerAccountBinding } from '../../domain/src/ledger-bindings.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { LedgerError } from '../../domain/src/options-ledger.ts';
import {
  LongOptionContextSchema,
  LongOptionPreviewSchema,
  LongOptionResultSchema,
} from '../../contracts/src/long-options.ts';
import type {
  LongOptionReadRequestSchema,
  LongOptionPreviewRequestSchema,
  LongOptionSaveRequestSchema,
} from '../../contracts/src/long-options.ts';
export interface LongOptionHumanContext {
  authority: 'HUMAN_UI';
  signal?: AbortSignal;
}
export interface LongOptionPorts {
  ledger: Pick<OptionsLedger, 'longOptionContext' | 'previewLongOption' | 'saveLongOption'>;
  binding(symbol: string): LedgerAccountBinding | null;
  allowedAccountIds(): readonly string[];
  withBindingLock<T>(work: () => T): T;
}
export class HumanLongOptionService {
  private readonly ports: LongOptionPorts;
  constructor(ports: LongOptionPorts) {
    this.ports = ports;
  }
  private check(
    input: {
      accountId: string;
      expectedBindingRevision: number;
      allowedScopes: readonly string[];
      input: { symbol: string };
    },
    context: LongOptionHumanContext,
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
      throw new TradingError('LONG_OPTION_BINDING', '账本账户归属或币种已改变，请重新核对。', 409);
    return binding;
  }
  private call<T>(work: () => T): T {
    try {
      return this.ports.withBindingLock(work);
    } catch (error) {
      if (error instanceof LedgerError)
        throw new TradingError(
          error.status === 409 ? 'LONG_OPTION_CONFLICT' : 'LONG_OPTION_BLOCKED',
          '期权收支未保存，请核对日期、期初覆盖、唯一来源、合约剩余张数和金额。',
          error.status,
        );
      throw error;
    }
  }
  context(
    input: ReturnType<typeof LongOptionReadRequestSchema.parse>,
    context: LongOptionHumanContext,
  ): ReturnType<typeof LongOptionContextSchema.parse> {
    return this.call(() => {
      const binding = this.check(input, context);
      const result = LongOptionContextSchema.parse(
        this.ports.ledger.longOptionContext(input.input, context.signal),
      );
      if (
        binding.ledgerRevision !== result.revision ||
        result.receipts.some(
          (r) => r.symbol !== input.input.symbol || r.source.accountId !== input.accountId,
        )
      )
        throw new TradingError('LONG_OPTION_BINDING', '账本已改变，请重新核对账户归属。', 409);
      return result;
    });
  }
  preview(
    input: ReturnType<typeof LongOptionPreviewRequestSchema.parse>,
    context: LongOptionHumanContext,
  ): ReturnType<typeof LongOptionPreviewSchema.parse> {
    return this.call(() => {
      const binding = this.check(input, context);
      if (
        binding.ledgerRevision !== input.input.revision ||
        binding.revision !== input.input.bindingRevision ||
        input.input.source.accountId !== input.accountId
      )
        throw new TradingError('LONG_OPTION_BINDING', '来源账户或账本版本不符。', 409);
      return LongOptionPreviewSchema.parse(
        this.ports.ledger.previewLongOption(input.input, context.signal),
      );
    });
  }
  save(
    input: ReturnType<typeof LongOptionSaveRequestSchema.parse>,
    context: LongOptionHumanContext,
  ): ReturnType<typeof LongOptionResultSchema.parse> {
    return this.call(() => {
      const binding = this.check(input, context);
      if (
        binding.ledgerRevision !== input.input.revision ||
        binding.revision !== input.input.bindingRevision ||
        input.input.source.accountId !== input.accountId
      )
        throw new TradingError('LONG_OPTION_BINDING', '来源账户或账本版本不符。', 409);
      // Hold the binding database lock while the ledger commits its own state/history/outbox.
      // No writes occur in this outer database; the receipt is atomic in the ledger.
      return LongOptionResultSchema.parse(
        this.ports.ledger.saveLongOption(input.input, context.signal),
      );
    });
  }
}
