import { HumanLedgerOptionOpenService } from '../../application/src/ledger-option-open.ts';
import type { LedgerOptionOpenPorts } from '../../application/src/ledger-option-open.ts';
import { ledgerAccountBindingForSymbol } from '../../contracts/src/ledger-bindings.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
export function createLedgerOptionOpenAdapter(input: {
  ledger: LedgerOptionOpenPorts['ledger'];
  allowedAccountIds: LedgerOptionOpenPorts['allowedAccountIds'];
  store: { get(kind: string, id: string): unknown; transaction<T>(work: () => T): T };
}): HumanLedgerOptionOpenService {
  return new HumanLedgerOptionOpenService({
    ledger: input.ledger,
    allowedAccountIds: input.allowedAccountIds,
    withBindingLock: (work) => input.store.transaction(work),
    binding: (symbol) => {
      const value = input.store.get('ledgerAccountBinding', symbol);
      if (value === null) return null;
      if (typeof value !== 'object' || Array.isArray(value))
        throw new TradingError('LEDGER_OPTION_OPEN_BINDING', '账本账户记录无效。', 409);
      const parsed = ledgerAccountBindingForSymbol(symbol).safeParse({ symbol, ...value });
      if (!parsed.success || parsed.data.symbol !== symbol)
        throw new TradingError('LEDGER_OPTION_OPEN_BINDING', '账本账户记录无效。', 409);
      return parsed.data;
    },
  });
}
