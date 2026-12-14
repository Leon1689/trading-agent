export interface BackgroundWorkSettings {
  schedulerEnabled: boolean;
  strategyMonitoringEnabled: boolean;
  listLimit: number;
}
export interface BackgroundWorkPorts {
  now(): number;
  expireLocalDayOrders(): void;
  alerts: { tick(signal?: AbortSignal): Promise<unknown[]> };
  briefs: {
    due(now: number, limit: number): readonly { id: string }[];
    run(id: string, signal?: AbortSignal): Promise<unknown>;
  };
  assistantJobs: { tick(signal?: AbortSignal): Promise<unknown[]> };
  orderMonitor: { tick(signal?: AbortSignal): Promise<unknown[]> };
  strategies: { tick(signal?: AbortSignal): Promise<unknown[]> };
  allocations?: { tick(signal?: AbortSignal): Promise<unknown[]> };
  failure(error: unknown): unknown;
}
