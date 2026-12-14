/** Compatibility constructor retains the original returned conditional service. */
import { createConditionalHost } from '../infrastructure/src/simulation-host.ts';
export { createConditionalPaper } from '../infrastructure/src/conditional-paper-adapters.ts';
export class ConditionalPaper {
  constructor(store, paper, now = Date.now) {
    return createConditionalHost(store, paper, now);
  }
}
