import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import type { DeploymentConfiguration } from '../../contracts/src/deployment-config.ts';
import { PaperSessionSchema } from '../../contracts/src/ibkr-paper.ts';
import { createHistoryCheck } from '../../application/src/ibkr-history.ts';
import { readStockActivity, historySession, stockHistoryBase } from './ibkr-history.ts';
import { ReadOnlyTransport, delay } from './read-transport.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
interface Store {
  db: DatabaseSync;
  transaction<T>(task: () => T): T;
  require(kind: string, key: string): unknown;
  put(kind: string, key: string, value: object, rev: number): unknown;
}
const kind = 'ibkrReadWindow';
const key = 'portfolioAnalystTransactions';
const marker = z.object({
  revision: z.number().int().safe().positive(),
  until: z.number().int().safe().positive(),
});
export function historyWindow(store: Store): { heldUntil(): number; hold(at: number): boolean } {
  function existing(): z.infer<typeof marker> {
    if (!store.db.prepare('SELECT 1 FROM records WHERE kind=? AND id=?').get(kind, key))
      return { revision: 0, until: 0 };
    const item = marker.safeParse(store.require(kind, key)).data;
    if (!item)
      throw new TradingError('HISTORY_WINDOW_UNKNOWN', '查询间隔无法核验，请稍后再试。', 409);
    return item;
  }
  return {
    heldUntil: () => existing().until,
    hold: (at: number) =>
      store.transaction(() => {
        const before = existing();
        if (before.until > at) return false;
        // Record only the next eligible time before touching the external endpoint.
        const until = at + 15 * 60_000;
        const saved = marker.parse(store.put(kind, key, { until }, before.revision));
        if (saved.revision !== before.revision + 1 || saved.until !== until)
          throw new TradingError('HISTORY_WINDOW_UNKNOWN', '查询间隔无法核验，请稍后再试。', 409);
        return true;
      }),
  };
}

export function paperActivityAdapter(input: {
  config: DeploymentConfiguration;
  store: Store;
  now: () => number;
  order: (id: string) => unknown;
}): ReturnType<typeof createHistoryCheck> {
  const { providers, execution } = input.config;
  const reader = providers.ibkr;
  const target = execution.ibkr;
  const base = reader?.baseUrl ?? '';
  const permitted = (id: string): boolean =>
    providers.mode === 'live' &&
    !!reader?.paperOnly &&
    reader.accountIds.length === 1 &&
    reader.accountIds[0] === id &&
    execution.mode === 'IBKR_PAPER' &&
    target?.environment === 'PAPER' &&
    target.requireSingleAccount === true &&
    target.accountIds.length === 1 &&
    target.accountIds[0] === id &&
    target.baseUrl === base &&
    stockHistoryBase(base);
  let last = 0;
  const verify = async (id: string, signal: AbortSignal): Promise<boolean> => {
    if (!permitted(id)) return false;
    try {
      const wait = Math.max(0, last + 5200 - Date.now());
      if (wait) await delay(wait, signal);
      signal.throwIfAborted();
      if (last + 5200 > Date.now()) return false;
      last = Date.now();
      if (!(await historySession(base, signal))) return false;
      const transport = new ReadOnlyTransport({
        ibkrBaseUrl: base,
        timeoutMs: 15000,
        minIntervalMs: 250,
        maxBytes: 65536,
      });
      const session = PaperSessionSchema.safeParse(
        await transport.get('ibkr', '/iserver/accounts', {}, {}, signal),
      ).data;
      return (
        !!session?.isPaper &&
        session.selectedAccount === id &&
        session.accounts.length === 1 &&
        session.accounts[0] === id
      );
    } catch {
      signal.throwIfAborted();
      return false;
    }
  };
  return createHistoryCheck({
    ...historyWindow(input.store),
    now: input.now,
    order: input.order,
    permitted,
    verify,
    observe: (stock, signal) => readStockActivity(base, stock, signal, input.now),
  });
}
