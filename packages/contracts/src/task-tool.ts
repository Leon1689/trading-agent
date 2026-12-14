import type { TaskResult, TradingTaskName } from './trading-tasks.ts';

export interface TaskInvocationContext {
  readonly fromModel?: boolean;
  selectedAccountId?: string;
  traceId?: string;
  taskId?: string;
  allowedScopes: readonly string[];
  signal?: AbortSignal;
  chatId?: string;
  sourceMessage?: string;
  previousStrategyQuestion?: string;
  assertCurrent?: () => void;
}
export type TaskHandlers = Readonly<
  Record<TradingTaskName, (input: unknown, context: TaskInvocationContext) => Promise<unknown>>
>;
export interface TaskToolOptions {
  allowedScopes: readonly string[];
  signal?: AbortSignal;
  runGuard?: () => void;
  binding?: {
    selectedAccountId?: string;
    traceId?: string;
    chatId?: string;
    sourceMessage?: string;
    previousStrategyQuestion?: string;
  };
  /** Trusted host limits can only lower registry limits, never model arguments. */
  limits?: { timeoutMs?: number; resultBudget?: number };
}
export interface TaskToolFailure {
  error: { code: string; message: string };
}
export interface TaskToolResult {
  content: { type: 'text'; text: string }[];
  details: TaskResult | TaskToolFailure;
  isError?: boolean;
}
/** The ten trading definitions share this seam; official native tools have their own contracts. */
export interface TaskToolDefinition {
  name: TradingTaskName;
  label: string;
  description: string;
  parameters: Record<string, unknown>;
  executionMode: 'sequential';
  execute(id: string, input: unknown, signal?: AbortSignal): Promise<TaskToolResult>;
}
export interface TaskToolInventory {
  tradingTaskCount: number;
  nativeToolCount: number;
  externalToolCount: number;
  total: number;
  effectiveNames: string[];
  schemaBytes: number;
}
export interface TaskToolBindings {
  createTools(handlers: TaskHandlers, options: TaskToolOptions): TaskToolDefinition[];
  inventory(nativeNames?: readonly string[], externalNames?: readonly string[]): TaskToolInventory;
}
