import type {
  BackgroundWorkPorts,
  BackgroundWorkSettings,
} from '../../domain/src/background-work.ts';

/** Scheduling composes observation and draft-only ports; it has no approval or submit port. */
export class BackgroundWorkService {
  private readonly ports: BackgroundWorkPorts;
  private readonly settings: Readonly<BackgroundWorkSettings>;
  constructor(ports: BackgroundWorkPorts, settings: BackgroundWorkSettings) {
    this.ports = ports;
    this.settings = Object.freeze({ ...settings });
  }
  async backgroundTick(signal?: AbortSignal): Promise<unknown[]> {
    signal?.throwIfAborted();
    const results = this.settings.schedulerEnabled ? await this.tick(signal) : [];
    signal?.throwIfAborted();
    results.push(...(await this.ports.orderMonitor.tick(signal)));
    signal?.throwIfAborted();
    if (this.settings.strategyMonitoringEnabled)
      results.push(...(await this.ports.strategies.tick(signal)));
    return results;
  }
  async tick(signal?: AbortSignal): Promise<unknown[]> {
    signal?.throwIfAborted();
    this.ports.expireLocalDayOrders();
    const results = [...(await this.ports.alerts.tick(signal))];
    for (const row of this.ports.briefs.due(this.ports.now(), this.settings.listLimit)) {
      signal?.throwIfAborted();
      try {
        results.push(await this.ports.briefs.run(row.id, signal));
      } catch (error) {
        if (signal?.aborted) throw error;
        results.push({ id: row.id, error: this.ports.failure(error) });
      }
    }
    signal?.throwIfAborted();
    results.push(...(await this.ports.assistantJobs.tick(signal)));
    signal?.throwIfAborted();
    if (this.ports.allocations) results.push(...(await this.ports.allocations.tick(signal)));
    return results;
  }
}
