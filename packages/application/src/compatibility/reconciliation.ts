import type {
  CompatibilityRoutes,
  IdMethod,
  InputMethod,
  ReadMethod,
} from '../../../domain/src/compatibility.ts';
import { inputId } from './input.ts';
export interface ReconciliationCompatibilityPorts {
  reconciliation: {
    create: InputMethod;
    get: IdMethod;
    list: ReadMethod;
    review: InputMethod;
  };
}
export function reconciliationCompatibility(
  p: ReconciliationCompatibilityPorts,
): CompatibilityRoutes {
  return Object.freeze({
    'reconcile.create': (input) => p.reconciliation.create(input),
    'reconcile.get': (input) => p.reconciliation.get(inputId(input)),
    'reconcile.list': () => p.reconciliation.list(),
    'reconcile.review': (input) => p.reconciliation.review(input),
  });
}
