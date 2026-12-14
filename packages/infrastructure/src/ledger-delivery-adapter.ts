import { HumanLedgerDeliveryService } from '../../application/src/ledger-delivery.ts';
import type { LedgerDeliveryPorts } from '../../application/src/ledger-delivery.ts';
import { ledgerAccountBindingForSymbol } from '../../contracts/src/ledger-bindings.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
export function createLedgerDeliveryAdapter(input: {
  ledger: LedgerDeliveryPorts['ledger'];
  allowedAccountIds: LedgerDeliveryPorts['allowedAccountIds'];
  store: { get(kind: string, id: string): unknown; transaction<T>(work: () => T): T };
}): HumanLedgerDeliveryService {
  return new HumanLedgerDeliveryService({
    ledger: input.ledger,
    allowedAccountIds: input.allowedAccountIds,
    withBindingLock: (work) => input.store.transaction(work),
    binding: (symbol) => {
      const value = input.store.get('ledgerAccountBinding', symbol);
      if (value === null) return null;
      if (typeof value !== 'object' || Array.isArray(value))
        throw new TradingError('LEDGER_DELIVERY_BINDING', '账本账户记录无效。', 409);
      const parsed = ledgerAccountBindingForSymbol(symbol).safeParse({ symbol, ...value });
      if (!parsed.success || parsed.data.symbol !== symbol)
        throw new TradingError('LEDGER_DELIVERY_BINDING', '账本账户记录无效。', 409);
      return parsed.data;
    },
  });
}
