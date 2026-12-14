import type {
  CompatibilityRoutes,
  ReadMethod,
  SignalMethod,
} from '../../../domain/src/compatibility.ts';
export interface LedgerCompatibilityPorts {
  ledger: {
    read: ReadMethod;
    propose: SignalMethod;
  };
}
export function ledgerCompatibility(p: LedgerCompatibilityPorts): CompatibilityRoutes {
  return Object.freeze({
    'ledger.read': () => p.ledger.read(),
    'ledger.propose': (input, context) => p.ledger.propose(input, context.signal),
  });
}
