export type MaintenanceOperation = 'scheduler.tick' | 'ledger.events.project';
export interface ServerMaintenancePorts {
  backgroundTick(signal: AbortSignal): Promise<unknown>;
  projectLedger?(): void;
  reportFailure(operation: MaintenanceOperation, error: unknown): void;
}
export interface ServerMaintenance {
  stop(): Promise<void>;
}

/** Serial background work only. No approval or submission capabilities are accepted. */
export function startServerMaintenance(
  ports: ServerMaintenancePorts,
  pollMs: number | null,
  signal: AbortSignal,
): ServerMaintenance {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let projectionTimer: ReturnType<typeof setInterval> | undefined;
  let pendingTick: Promise<void> | undefined;
  let stopPromise: Promise<void> | undefined;
  const failures: unknown[] = [];
  function clearTimers(): void {
    clearTimeout(timer);
    clearInterval(projectionTimer);
  }
  function report(operation: MaintenanceOperation, error: unknown): void {
    if (signal.aborted || stopped) return;
    try {
      ports.reportFailure(operation, error);
    } catch (failure) {
      // A failed audit sink cannot cause unhandled rejections or an endless failing loop.
      failures.push(failure);
      stopped = true;
      clearTimers();
    }
  }
  function schedule(): void {
    if (stopped || signal.aborted || pollMs === null) return;
    timer = setTimeout(() => {
      if (stopped || signal.aborted) return;
      pendingTick = Promise.resolve()
        .then(() => {
          if (stopped || signal.aborted) return;
          return ports.backgroundTick(signal);
        })
        .then(() => undefined)
        .catch((error: unknown) => report('scheduler.tick', error))
        .finally(schedule);
    }, pollMs);
    timer.unref();
  }
  if (pollMs !== null && (!Number.isSafeInteger(pollMs) || pollMs <= 0))
    throw new Error('Invalid maintenance interval.');
  signal.addEventListener('abort', clearTimers, { once: true });
  schedule();
  if (ports.projectLedger && !signal.aborted) {
    projectionTimer = setInterval(() => {
      if (stopped || signal.aborted) return;
      try {
        ports.projectLedger?.();
      } catch (error) {
        report('ledger.events.project', error);
      }
    }, 1000);
    projectionTimer.unref();
  }
  return {
    stop() {
      if (stopPromise) return stopPromise;
      stopped = true;
      clearTimers();
      signal.removeEventListener('abort', clearTimers);
      stopPromise = (async () => {
        await pendingTick;
        if (failures.length) throw new AggregateError(failures, 'Server maintenance audit failed.');
      })();
      return stopPromise;
    },
  };
}
