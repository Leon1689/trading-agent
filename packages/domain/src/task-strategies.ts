import type { TaskStrategyVersion, TradingTaskDependencies } from './trading-task-ports.ts';

export interface TaskStrategyHead {
  id: string;
  revision: number;
  version: number;
  versionId: string;
  requiredScopes: string[];
}
export interface TaskStrategyRepository {
  transaction<T>(work: () => T): T;
  getHead(id: string): TaskStrategyHead | null;
  getVersion(id: string): TaskStrategyVersion | null;
  isArchived(id: string): boolean;
  saveVersion(value: TaskStrategyVersion): TaskStrategyVersion;
  saveHead(value: Omit<TaskStrategyHead, 'revision'>, expectedRevision: number): void;
}
export type TaskStrategies = NonNullable<TradingTaskDependencies['strategies']>;
