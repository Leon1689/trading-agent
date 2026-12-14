import type { RequestCorrelation, RunDiagnostics } from './run-diagnostics.ts';
import type { RuleBacktestData } from './strategy-rules.ts';
import type { TaskStrategyVersion } from './trading-task-ports.ts';

export type StrategyMonitorStatus = 'RUNNING' | 'WAITING_DATA' | 'PAUSED' | 'ERROR' | 'ENDED';
export type StrategyDataSource =
  { kind: 'UPLOADED_SNAPSHOT'; snapshotId: string } | { kind: 'PROVIDER'; providerId: string };
export interface StrategyControlContext extends RequestCorrelation {
  allowedScopes: readonly string[];
  authority?: 'HUMAN_UI';
  signal?: AbortSignal;
  assertCurrent?(): void;
}
export interface StrategyDataSnapshot {
  id: string;
  name: string;
  createdAt: string;
  asOf: string;
  immutable: true;
  authority: 'USER_SUPPLIED_RULE_DATA';
  data: RuleBacktestData;
  hash: string;
  requiredScopes: string[];
}
export interface StrategyMonitor {
  diagnostics?: RunDiagnostics;
  id: string;
  revision: number;
  strategyId: string;
  strategyVersionId: string;
  mode: 'LOCAL_MONITOR' | 'PAPER_DRAFT_ONLY';
  accountId: string | null;
  intervalSeconds: number;
  checkDelaySeconds?: number;
  startDate: string;
  costs: { costBps: number; annualRiskFreeRate: number; periodsPerYear: number };
  source: StrategyDataSource;
  status: StrategyMonitorStatus;
  requiredScopes: string[];
  createdAt: string;
  nextCheckAt: string | null;
  endedAt: string | null;
  runId: string | null;
  leaseUntil: string | null;
  failures: number;
  lastError: string | null;
  lastDataAsOf: string | null;
  lastSessionDate: string | null;
  lastSessionCloseAt: string | null;
  historyPrefixHash: string | null;
  lastSignalKey: string | null;
  lastDraftId: string | null;
  lastValue: number | null;
  pausedReason: string | null;
  resumeAt: string[];
  liveMarketData: false;
}
export interface StrategyArchive {
  strategyId: string;
  headVersion: number;
  headVersionId: string;
  archivedAt: string;
  authority: 'HUMAN_UI';
  requiredScopes: string[];
  versionsPreserved: true;
  backtestsPreserved: true;
  ordersPreserved: true;
}
export interface StrategyControlRepository {
  transaction<T>(work: () => T): T;
  listMonitors(): StrategyMonitor[];
  getMonitor(id: string): StrategyMonitor | null;
  saveMonitor(input: Omit<StrategyMonitor, 'revision'>, expectedRevision: number): StrategyMonitor;
  getSnapshot(id: string): StrategyDataSnapshot | null;
  saveSnapshot(input: StrategyDataSnapshot): StrategyDataSnapshot;
  getArchive(strategyId: string): StrategyArchive | null;
  saveArchive(input: StrategyArchive): StrategyArchive;
  getHead(
    strategyId: string,
  ): { id: string; version: number; versionId: string; requiredScopes: string[] } | null;
  getVersion(id: string): TaskStrategyVersion | null;
  signalSeen(key: string): boolean;
  saveSignal(input: {
    id: string;
    monitorId: string;
    strategyVersionId: string;
    signalAt: string;
    action: string;
    draftId: string | null;
    diagnostics?: RunDiagnostics;
  }): void;
  audit(input: {
    diagnostics?: RunDiagnostics;
    traceId?: string;
    operation: string;
    monitorId?: string;
    strategyId?: string;
    strategyVersionId?: string;
    status?: string;
    code?: string;
  }): void;
  notify(input: {
    id: string;
    monitorId: string;
    strategyVersionId: string;
    diagnostics?: RunDiagnostics;
    title: string;
    message: string;
    createdAt: string;
    requiredScopes: string[];
  }): void;
}
export interface StrategyControlsDependencies {
  repository: StrategyControlRepository;
  now(): number;
  createId(): string;
  hash(value: unknown): string;
  maxActiveMonitors: number;
  leaseMs: number;
  maxPaperSignalAgeMs: number;
  isPaperAccountAllowed(accountId: string): boolean;
  readProvider?(
    source: { providerId: string; strategyVersionId: string },
    context: StrategyControlContext,
  ): Promise<{ data: RuleBacktestData; authority: 'PROVIDER_HISTORY' }>;
  providerConfigured?(providerId: string): boolean;
  createDraft?(
    input: {
      monitorId: string;
      strategyVersionId: string;
      signalKey: string;
      executionPlan: {
        signalAt: string;
        calendar: 'XNYS' | 'XNAS';
        timezone: 'America/New_York' | 'UTC';
        intendedAt: 'NEXT_SESSION_OPEN' | 'NEXT_SESSION_CLOSE';
        automaticSubmission: false;
      };
      accountId: string;
      fields: {
        accountId: string;
        symbol: string;
        assetClass: 'STOCK';
        side: 'BUY' | 'SELL';
        positionEffect: 'OPEN' | 'CLOSE';
      };
    },
    correlation?: RequestCorrelation,
  ): { id: string };
}
