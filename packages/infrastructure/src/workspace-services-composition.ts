import { createWorkspaceFeatures } from './workspace-features-adapters.ts';
import { createAssistantJobs } from './assistant-job-adapters.ts';
import { createAlertService } from './alert-adapters.ts';
import { createFileService } from './file-adapters.ts';
import { createOrderMonitor } from './order-monitor-adapters.ts';
import { serviceFailure } from './service-composition-types.ts';
import type { ServiceReadPort } from './service-composition-types.ts';
import type { DeploymentConfiguration } from '../../contracts/src/deployment-config.ts';

type WorkspaceInput = Parameters<typeof createWorkspaceFeatures>[0];
type JobsInput = Parameters<typeof createAssistantJobs>[0];
type AlertsInput = Parameters<typeof createAlertService>[0];
type MonitorInput = Parameters<typeof createOrderMonitor>[0];
export interface WorkspaceServicesInput {
  store: WorkspaceInput['store'] &
    JobsInput['store'] &
    AlertsInput['store'] &
    MonitorInput['store'];
  config: Pick<
    DeploymentConfiguration,
    'limits' | 'scheduler' | 'providers' | 'orderMonitoring' | 'execution'
  >;
  providers: ServiceReadPort;
  sessions: WorkspaceInput['sessions'];
  researchBrief: WorkspaceInput['researchBrief'];
  readSnapshot: JobsInput['readSnapshot'];
  conditions: JobsInput['conditions'];
  holdings: JobsInput['holdings'];
  orders: MonitorInput['orders'];
  activeAlerts: AlertsInput['active'];
  failure: AlertsInput['failure'];
  now(): number;
}
export interface WorkspaceServices {
  workspace: ReturnType<typeof createWorkspaceFeatures>;
  assistantJobs: ReturnType<typeof createAssistantJobs>;
  files: ReturnType<typeof createFileService>;
  alerts: ReturnType<typeof createAlertService>;
  orderMonitor: ReturnType<typeof createOrderMonitor>;
}
export function createWorkspaceServices(input: WorkspaceServicesInput): WorkspaceServices {
  const { store, config, providers, now, activeAlerts, failure } = input;
  const orderMonitor = createOrderMonitor({
    store,
    orders: input.orders,
    settings: {
      enabled: config.orderMonitoring.enabled,
      intervalMs: config.orderMonitoring.intervalMs,
      maxFailures: config.orderMonitoring.maxFailures,
      listLimit: config.limits.listLimit,
      executionMode: config.execution.mode,
    },
    now,
    createError: serviceFailure,
  });
  const workspace = createWorkspaceFeatures({
    store,
    now,
    limits: config.limits,
    scheduler: { ...config.scheduler },
    sessions: input.sessions,
    researchBrief: input.researchBrief,
    fail: serviceFailure,
  });
  const assistantJobs = createAssistantJobs({
    store,
    fail: serviceFailure,
    now,
    settings: {
      minIntervalMs: config.scheduler.minIntervalMs,
      backgroundEnabled: config.scheduler.enabled,
      listLimit: config.limits.listLimit,
      accountIds: [...(config.providers.ibkr?.accountIds ?? [])],
    },
    allowedAccountIds: () =>
      providers.readAccountIds?.() ?? config.providers.ibkr?.accountIds ?? [],
    readSnapshot: input.readSnapshot,
    quotes: {
      stock: (symbol, signal, diagnostics) =>
        providers.request(
          'market.quote',
          { symbol },
          { signal, traceId: diagnostics?.traceId, taskId: diagnostics?.taskId },
        ),
      options: (args, signal, diagnostics) =>
        providers.request('market.options', args, {
          signal,
          traceId: diagnostics?.traceId,
          taskId: diagnostics?.taskId,
        }),
    },
    conditions: input.conditions,
    holdings: input.holdings,
  });
  const files = createFileService({ store, limits: config.limits, fail: serviceFailure });
  const alerts = createAlertService({
    store,
    active: activeAlerts,
    settings: {
      minIntervalMs: config.scheduler.minIntervalMs,
      listLimit: config.limits.listLimit,
      enabled: config.scheduler.enabled,
    },
    publicRead: (operation, args, signal, diagnostics) =>
      providers.request(operation, args, {
        signal,
        traceId: diagnostics?.traceId,
        taskId: diagnostics?.taskId,
      }),
    stockQuote: (args, signal, diagnostics) =>
      providers.request('market.quote', args, {
        signal,
        traceId: diagnostics?.traceId,
        taskId: diagnostics?.taskId,
      }),
    marketNews: (args, signal, diagnostics) =>
      providers.request('market.news', args, {
        signal,
        traceId: diagnostics?.traceId,
        taskId: diagnostics?.taskId,
      }),
    predictionDetail: (args, signal, diagnostics) =>
      providers.request('predict.detail', args, {
        signal,
        traceId: diagnostics?.traceId,
        taskId: diagnostics?.taskId,
      }),
    now,
    fail: serviceFailure,
    failure,
  });
  return { workspace, assistantJobs, files, alerts, orderMonitor };
}
