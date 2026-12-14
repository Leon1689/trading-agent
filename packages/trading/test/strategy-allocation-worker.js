import { parentPort, workerData } from 'node:worker_threads';
import { TradingStore } from '../../infrastructure/src/trading-store.ts';
import { createStrategyAllocationAdapter } from '../../infrastructure/src/strategy-allocation-adapters.ts';
const store = new TradingStore(workerData.path);
try {
  const app = createStrategyAllocationAdapter({
    store,
    now: () => Date.parse(workerData.now),
    allowedAccount: () => true,
    schedulingEnabled: () => true,
    createDraft: () => {
      throw new Error('Background cannot draft');
    },
  });
  parentPort.postMessage(
    app.system.tick({ allowedScopes: ['portfolio', 'compute'] }).map((row) => row.id),
  );
} finally {
  store.close();
}
