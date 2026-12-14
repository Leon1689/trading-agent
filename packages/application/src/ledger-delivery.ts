import type { OptionsLedger } from './options-ledger.ts';
import type { LedgerAccountBinding } from '../../domain/src/ledger-bindings.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { LedgerError } from '../../domain/src/options-ledger.ts';
import {
  LedgerDeliveryContextSchema,
  LedgerDeliveryPreviewSchema,
  LedgerDeliveryResultSchema,
} from '../../contracts/src/ledger-delivery.ts';
import type {
  LedgerDeliveryReadRequestSchema,
  LedgerDeliveryPreviewRequestSchema,
  LedgerDeliverySaveRequestSchema,
} from '../../contracts/src/ledger-delivery.ts';
export interface DeliveryHumanContext {
  authority: 'HUMAN_UI';
  signal?: AbortSignal;
}
export interface LedgerDeliveryPorts {
  ledger: Pick<OptionsLedger, 'deliveryContext' | 'previewDelivery' | 'saveDelivery'>;
  binding(symbol: string): LedgerAccountBinding | null;
  allowedAccountIds(): readonly string[];
  withBindingLock<T>(work: () => T): T;
}
export class HumanLedgerDeliveryService {
  private readonly ports: LedgerDeliveryPorts;
  constructor(ports: LedgerDeliveryPorts) {
    this.ports = ports;
  }
  private check(
    input: {
      accountId: string;
      expectedBindingRevision: number;
      allowedScopes: readonly string[];
      input: { symbol: string };
    },
    context: DeliveryHumanContext,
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
      binding.authority !== 'HUMAN_UI' ||
      binding.currency !== 'USD' ||
      binding.accountId !== input.accountId ||
      binding.revision !== input.expectedBindingRevision ||
      !this.ports.allowedAccountIds().includes(input.accountId)
    )
      throw new TradingError(
        'LEDGER_DELIVERY_BINDING',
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
          error.status === 409 ? 'LEDGER_DELIVERY_CONFLICT' : 'LEDGER_DELIVERY_BLOCKED',
          '交割未保存，请核对原版本、日期、事件来源、股票批次、费用及乘数。',
          error.status,
        );
      throw error;
    }
  }
  context(
    input: ReturnType<typeof LedgerDeliveryReadRequestSchema.parse>,
    context: DeliveryHumanContext,
  ): ReturnType<typeof LedgerDeliveryContextSchema.parse> {
    return this.call(() => {
      const binding = this.check(input, context);
      const result = LedgerDeliveryContextSchema.parse(
        this.ports.ledger.deliveryContext(input.input, context.signal),
      );
      if (binding.ledgerRevision !== result.revision)
        throw new TradingError('LEDGER_DELIVERY_BINDING', '账本已改变，请重新核对账户归属。', 409);
      return result;
    });
  }
  preview(
    input: ReturnType<typeof LedgerDeliveryPreviewRequestSchema.parse>,
    context: DeliveryHumanContext,
  ): ReturnType<typeof LedgerDeliveryPreviewSchema.parse> {
    return this.call(() => {
      const binding = this.check(input, context);
      if (
        binding.ledgerRevision !== input.input.revision ||
        binding.revision !== input.input.bindingRevision ||
        input.input.source.accountId !== input.accountId
      )
        throw new TradingError('LEDGER_DELIVERY_BINDING', '来源账户或账本版本不符。', 409);
      return LedgerDeliveryPreviewSchema.parse(
        this.ports.ledger.previewDelivery(input.input, context.signal),
      );
    });
  }
  save(
    input: ReturnType<typeof LedgerDeliverySaveRequestSchema.parse>,
    context: DeliveryHumanContext,
  ): ReturnType<typeof LedgerDeliveryResultSchema.parse> {
    return this.call(() => {
      const binding = this.check(input, context);
      if (
        binding.ledgerRevision !== input.input.revision ||
        binding.revision !== input.input.bindingRevision ||
        input.input.source.accountId !== input.accountId
      )
        throw new TradingError('LEDGER_DELIVERY_BINDING', '来源账户或账本版本不符。', 409);
      // Hold the binding database lock while the ledger commits its own state/history/outbox.
      // No writes occur in this outer database; delivery evidence is atomic in the ledger.
      return LedgerDeliveryResultSchema.parse(
        this.ports.ledger.saveDelivery(input.input, context.signal),
      );
    });
  }
}
