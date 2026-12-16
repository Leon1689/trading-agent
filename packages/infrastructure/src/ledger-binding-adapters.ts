import { LedgerStateSchema } from '../../contracts/src/options-ledger.ts';
import { ledgerSourceAccountMismatch, ledgerTradeSources } from '../../domain/src/ledger-source.ts';
import { createLedgerBindings } from '../../application/src/ledger-bindings.ts';
import {
  ledgerAccountBindingForSymbol,
  LedgerBindingSnapshotSchema,
} from '../../contracts/src/ledger-bindings.ts';
import type {
  LedgerAccountBinding,
  LedgerBindingRepository,
} from '../../domain/src/ledger-bindings.ts';

export interface LedgerBindingStore {
  get(kind: string, id: string): unknown;
  put(kind: string, id: string, body: object, revision: number): unknown;
  transaction<T>(work: () => T): T;
  append(event: object): void;
}
export function createLedgerBindingAdapter(input: {
  store: LedgerBindingStore;
  readLedger(): unknown;
  readReceipts?(): unknown;
  allowedAccountIds(): readonly string[];
  createError(code: string, message: string, status: number): Error;
}): ReturnType<typeof createLedgerBindings> {
  const bindings: LedgerBindingRepository = {
    get(symbol) {
      const value = input.store.get('ledgerAccountBinding', symbol);
      if (value == null) return null;
      if (typeof value !== 'object' || Array.isArray(value))
        throw input.createError('BINDING_INVALID', '账户映射记录格式无效。', 500);
      const parsed = ledgerAccountBindingForSymbol(symbol).safeParse({ symbol, ...value });
      if (!parsed.success)
        throw input.createError(
          'BINDING_INVALID',
          '账户映射记录身份或内容无效，请保留原记录并核对。',
          500,
        );
      return parsed.data;
    },
    save(record, revision): LedgerAccountBinding {
      return ledgerAccountBindingForSymbol(record.symbol).parse(
        input.store.put('ledgerAccountBinding', record.symbol, record, revision),
      );
    },
    transaction: (work) => input.store.transaction(work),
    audit: (event) => input.store.append(event),
  };
  return createLedgerBindings({
    ledger: { read: () => LedgerBindingSnapshotSchema.parse(input.readLedger()) },
    bindings,
    receiptOwnerMatches: (symbol, account, currency) => {
      if (!input.readReceipts) return true;
      const raw = input.readReceipts();
      if (!raw || typeof raw !== 'object' || (!('trades' in raw) && !('longOptionEvents' in raw)))
        return true;
      const parsed = LedgerStateSchema.safeParse(raw);
      if (!parsed.success) return false;
      const state = parsed.data;
      if (ledgerSourceAccountMismatch(state, symbol, account)) return false;
      const hasReceipts =
        state.longOptionEvents?.some((row) => row.symbol === symbol) ||
        state.trades.some((t) => t.symbol === symbol && ledgerTradeSources(t).length > 0);
      return !hasReceipts || currency === 'USD';
    },
    allowedAccountIds: input.allowedAccountIds,
    createError: input.createError,
  });
}
