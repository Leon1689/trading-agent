import type { CompatibilityRoutes, ContextMethod } from '../../../domain/src/compatibility.ts';
export interface AccountsCompatibilityPorts {
  accounts: {
    list: ContextMethod;
    capture: ContextMethod;
    listSnapshots: ContextMethod;
    getSnapshot: ContextMethod;
  };
  holdings: {
    list: ContextMethod;
    get: ContextMethod;
  };
}
export function accountsCompatibility(p: AccountsCompatibilityPorts): CompatibilityRoutes {
  return Object.freeze({
    'broker.accounts': (input, context) => p.accounts.list(input, context),
    'broker.snapshot': (input, context) => p.accounts.capture(input, context),
    'snapshot.list': (input, context) => p.accounts.listSnapshots(input, context),
    'snapshot.get': (input, context) => p.accounts.getSnapshot(input, context),
    'holdings.reports': (input, context) => p.holdings.list(input, context),
    'holdings.report': (input, context) => p.holdings.get(input, context),
  });
}
