import { TradingError } from '../../domain/src/trading-error.ts';

export interface ActiveHostOperations {
  active: Set<Promise<unknown>>;
  shutdown: AbortController;
}
/** Capture synchronous throws and keep every started operation owned until it settles. */
export function trackHostOperation<T>(
  state: ActiveHostOperations,
  work: () => T | Promise<T>,
): Promise<T> {
  const pending = Promise.resolve()
    .then(() => {
      if (state.shutdown.signal.aborted) throw new TradingError('CLOSING', '服务正在关闭。', 503);
      return work();
    })
    .finally(() => state.active.delete(pending));
  state.active.add(pending);
  return pending;
}
export interface CompatibilityLifetime {
  readonly state: ActiveHostOperations;
  stop(): void;
  close(): Promise<void>;
  schedule(
    tick: (signal: AbortSignal) => Promise<unknown>,
    interval: number,
    report: (error: unknown) => void,
  ): void;
}
/** Optional legacy host only: serial maintenance, tracked calls, then service and ledger disposal. */
export function createCompatibilityLifetime(ports: {
  closeService(): void | Promise<void>;
  closeLedger(): void | Promise<void>;
}): CompatibilityLifetime {
  const state: ActiveHostOperations = { active: new Set(), shutdown: new AbortController() };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closing: Promise<void> | undefined;
  let scheduled = false;
  const stop = (): void => {
    state.shutdown.abort();
    clearTimeout(timer);
  };
  return {
    state,
    stop,
    close() {
      if (closing) return closing;
      stop();
      closing = Promise.resolve().then(async () => {
        await Promise.allSettled([...state.active]);
        const failures: unknown[] = [];
        for (const dispose of [() => ports.closeService(), () => ports.closeLedger()]) {
          try {
            await dispose();
          } catch (error) {
            failures.push(error);
          }
        }
        if (failures.length) throw new AggregateError(failures, 'Legacy host shutdown failed.');
      });
      return closing;
    },
    schedule(tick, interval, report) {
      if (scheduled || state.shutdown.signal.aborted || !Number.isInteger(interval) || interval < 1)
        throw new TradingError('INVALID_SCHEDULER', '兼容宿主调度状态无效。', 500);
      scheduled = true;
      const next = (): void => {
        if (state.shutdown.signal.aborted) return;
        timer = setTimeout(() => {
          // The tracked promise includes reporting. A failed reporter cannot become an unhandled rejection.
          void trackHostOperation(state, async () => {
            try {
              await tick(state.shutdown.signal);
            } catch (error) {
              if (!state.shutdown.signal.aborted) report(error);
            }
          }).then(next, next);
        }, interval);
        timer.unref();
      };
      next();
    },
  };
}

export async function attachCompatibilityHost(
  lifetime: CompatibilityLifetime,
  install: () => void,
): Promise<void> {
  try {
    install();
  } catch (error) {
    try {
      await lifetime.close();
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Legacy host startup and cleanup failed.', {
        cause: error,
      });
    }
    throw error;
  }
}
