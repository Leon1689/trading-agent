import { z } from 'zod';
import { isDocument } from '../../application/src/tasks/common.ts';
import { PredictionSettlementSchema } from '../../contracts/src/prediction-rules.ts';
import {
  TRADING_TASK_DESCRIPTORS,
  TASK_INPUT_SCHEMAS,
  TRADING_TASK_NAMES,
  TaskResultSchema,
} from '../../contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../contracts/src/trading-tasks.ts';

import type {
  TaskHandlers,
  TaskToolOptions,
  TaskToolDefinition,
  TaskToolInventory,
} from '../../contracts/src/task-tool.ts';
export type { TaskToolOptions } from '../../contracts/src/task-tool.ts';

function failureCode(error: unknown): string {
  if (error instanceof z.ZodError) return 'INVALID_TASK_CONTRACT';
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string' &&
    /^[A-Z][A-Z0-9_]{0,63}$/.test(error.code)
  )
    return error.code;
  if (error instanceof Error && error.name === 'AbortError') return 'CANCELLED';
  if (error instanceof Error && error.name === 'TimeoutError') return 'TASK_TIMEOUT';
  return 'TASK_FAILED';
}

function lowerLimit(requested: number | undefined, maximum: number, minimum: number): number {
  if (requested === undefined) return maximum;
  if (!Number.isSafeInteger(requested) || requested < minimum || requested > maximum) {
    throw new Error('Task execution limits must be positive and cannot exceed registry limits.');
  }
  return requested;
}

/** Keep original result details in the journal. For one verified market
 * the native context needs one copy of the full rules and normalized prices,
 * not another copy inside each free-form upstream payload. */
function predictionContext(result: TaskResult, elapsedMs: number, bytes: number): string | null {
  if (
    result.task !== 'research_prediction' ||
    !result.data ||
    result.data.markets.length ||
    result.data.events.length !== 1 ||
    result.delivery
  )
    return null;
  const event = result.data.events[0];
  if (
    !event ||
    event.orderbook ||
    !isDocument(event.detail) ||
    !Array.isArray(event.detail.data) ||
    event.detail.data.length !== 1
  )
    return null;
  const row = event.detail.data[0];
  if (
    !isDocument(row) ||
    row.id !== event.id ||
    row.platform !== event.platform ||
    !isDocument(row.raw)
  )
    return null;
  const parsed = PredictionSettlementSchema.safeParse(row.settlement);
  if (!parsed.success || parsed.data.id !== row.id || parsed.data.platform !== row.platform)
    return null;
  const terms = parsed.data;
  const rules =
    terms.platform === 'kalshi'
      ? [terms.primary, terms.supplement].filter(Boolean).join('\n')
      : terms.description;
  if (!rules || row.rules !== rules) return null;
  const projected = { ...row };
  delete projected.raw;
  delete projected.rules;
  return JSON.stringify(
    TaskResultSchema.parse({
      ...result,
      data: {
        ...result.data,
        events: [{ ...event, detail: { ...event.detail, data: [projected] } }],
      },
      delivery: {
        elapsedMs,
        fullResultBytes: bytes,
        omittedPaths: ['data.events.0.detail.data.0.raw', 'data.events.0.detail.data.0.rules'],
        fullResultLocation: 'task_details',
      },
    }),
  );
}
/** Limit the model presentation only. Financial calculations always use complete inputs. */
export function presentTaskResult(result: TaskResult, budget: number, elapsedMs: number): string {
  const text = JSON.stringify(result);
  const bytes = new TextEncoder().encode(text).length;
  const projected = predictionContext(result, elapsedMs, bytes);
  if (projected && new TextEncoder().encode(projected).length <= budget) return projected;
  if (bytes <= budget) return text;
  const summary = TaskResultSchema.parse({
    task: result.task,
    taskId: result.taskId,
    ...(result.diagnostics
      ? { diagnostics: { traceId: result.diagnostics.traceId, accounts: null } }
      : {}),
    generatedAt: result.generatedAt,
    status: result.status === 'BLOCKED' ? 'BLOCKED' : 'PARTIAL',
    data: null,
    sources: [],
    missing: [],
    effects: result.effects,
    submitted: false,
    warnings: [
      '结果超出模型展示预算；不能仅凭此摘要作交易判断。完整结果和风险依据保留在任务详情。',
    ],
    nextActions: ['查看本次任务详情，或缩小研究范围重新查询；不要把省略字段当成零或没有风险。'],
    delivery: {
      elapsedMs,
      fullResultBytes: bytes,
      omittedPaths: [
        'data',
        'sources',
        'missing',
        'warnings',
        'nextActions',
        ...(result.diagnostics?.accounts ? ['diagnostics.accounts'] : []),
      ],
      fullResultLocation: 'task_details',
    },
  });
  return JSON.stringify(summary);
}

// Review metadata belongs to the authenticated browser only. Never expose an
// acceptance field as an argument in the shared model inventory.
const modelDesign = TASK_INPUT_SCHEMAS.design_strategy.omit({ clarification: true });
/** All model entry points share these exact names and schemas; grants remain outside tool input. */
export function createTaskTools(
  handlers: TaskHandlers,
  options: TaskToolOptions,
): TaskToolDefinition[] {
  const allowedScopes = Object.freeze([...options.allowedScopes]);
  return TRADING_TASK_DESCRIPTORS.map((descriptor) => ({
    name: descriptor.name,
    label: descriptor.label,
    description:
      `${descriptor.description}\nRequired scopes: ${descriptor.requiredScopes.join(', ') || 'input dependent'}. ` +
      `Optional scopes: ${descriptor.optionalScopes.join(', ') || 'none'}. ` +
      `Effects: ${descriptor.effects.join('; ') || 'read-only computation'}. Never confirms or submits orders.`,
    parameters: z.toJSONSchema(
      descriptor.name === 'design_strategy' ? modelDesign : descriptor.inputSchema,
      { io: 'input', target: 'draft-7' },
    ),
    executionMode: 'sequential' as const,
    execute: async (_id: string, input: unknown, signal?: AbortSignal) => {
      const timeout = new AbortController();
      const timeoutMs = lowerLimit(options.limits?.timeoutMs, descriptor.timeoutMs, 1);
      const resultBudget = lowerLimit(options.limits?.resultBudget, descriptor.resultBudget, 2048);
      const timer = setTimeout(
        () => timeout.abort(new DOMException('Task deadline exceeded.', 'TimeoutError')),
        timeoutMs,
      );
      timer.unref?.();
      const signals = [signal, options.signal, timeout.signal].filter(
        (item): item is AbortSignal => item !== undefined,
      );
      const combined = AbortSignal.any(signals);
      const started = performance.now();
      const assertCurrent = (): void => {
        if (performance.now() - started >= timeoutMs) {
          timeout.abort(new DOMException('Task deadline exceeded.', 'TimeoutError'));
        }
        combined.throwIfAborted();
        options.runGuard?.();
      };
      let onAbort: (() => void) | undefined;
      try {
        assertCurrent();
        const parsed = (
          descriptor.name === 'design_strategy' ? modelDesign : descriptor.inputSchema
        ).parse(input);
        const pending = handlers[descriptor.name](parsed, {
          allowedScopes,
          ...options.binding,
          fromModel: true,
          assertCurrent,
          signal: combined,
        });
        const interrupted = new Promise<never>((_resolve, reject) => {
          onAbort = () => reject(combined.reason);
          combined.addEventListener('abort', onAbort, { once: true });
          if (combined.aborted) onAbort();
        });
        const value = await Promise.race([pending, interrupted]);
        assertCurrent();
        const result = TaskResultSchema.parse(value);
        return {
          content: [
            {
              type: 'text' as const,
              text: presentTaskResult(result, resultBudget, performance.now() - started),
            },
          ],
          details: result,
          ...(result.status === 'BLOCKED' ? { isError: true } : {}),
        };
      } catch (error) {
        const code = failureCode(error);
        const details = { error: { code, message: '任务未完成；请核对输入、权限和数据来源。' } };
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(details) }],
          details,
          isError: true,
        };
      } finally {
        clearTimeout(timer);
        if (onAbort) combined.removeEventListener('abort', onAbort);
      }
    },
  }));
}

export function taskToolInventory(
  nativeNames: readonly string[] = [],
  externalNames: readonly string[] = [],
): TaskToolInventory {
  const names = [...TRADING_TASK_NAMES, ...nativeNames, ...externalNames];
  if (new Set(names).size !== names.length)
    throw new Error('Tool names must be unique across registries.');
  return {
    tradingTaskCount: TRADING_TASK_NAMES.length,
    nativeToolCount: nativeNames.length,
    externalToolCount: externalNames.length,
    total: names.length,
    effectiveNames: names,
    schemaBytes: TRADING_TASK_DESCRIPTORS.reduce(
      (sum, task) =>
        sum +
        new TextEncoder().encode(
          JSON.stringify(z.toJSONSchema(task.inputSchema, { io: 'input', target: 'draft-7' })),
        ).length,
      0,
    ),
  };
}
