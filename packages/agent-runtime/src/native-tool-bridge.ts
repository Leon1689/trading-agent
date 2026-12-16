import type { ToolDefinition } from '@earendil-works/pi-coding-agent';
import { z } from 'zod';
import { NativeToolResultSchema } from '../../contracts/src/native-tool-result.ts';
import type { NativeToolResult } from '../../contracts/src/native-tool-result.ts';
import { TASK_INPUT_SCHEMAS, TaskResultSchema } from '../../contracts/src/trading-tasks.ts';
import {
  nativeToolFailure,
  PiRunError,
  runtimeAbortError,
  untilRuntimeAbort,
} from './runtime-support.ts';

export interface NativeToolInput {
  name: string;
  label?: string;
  description: string;
  parameters: ToolDefinition['parameters'];
  execute(
    id: string,
    args: unknown,
    signal: AbortSignal,
    update: (partial: unknown) => void,
  ): unknown | PromiseLike<unknown>;
}
interface BridgePorts {
  sanitize(value: unknown): unknown;
  failure(): PiRunError | undefined;
  rememberFailure(error: PiRunError): void;
  closed(): boolean;
}

/** A single turn's tool execution gate. Registration/scope validation remains with the host. */
export function createNativeToolBridge(
  inputs: readonly NativeToolInput[],
  maxToolCalls: number,
  turnSignal: AbortSignal,
  ports: BridgePorts,
): NativeToolBridge {
  const limit = z.number().int().min(0).max(1000).parse(maxToolCalls);
  let toolCalls = 0;
  let executedToolCalls = 0;
  // One turn, one set of grants. Only single-purpose, read-only SEC queries may share a result.
  // A new turn, a different CIK/period, private data or any write always reaches the normal gate.
  const filings = new Map<string, NativeToolResult>();
  const tools = inputs.map((definition) => {
    // Capture the selected implementation and metadata, so a caller cannot swap it mid-turn.
    const tool = { ...definition };
    return {
      name: tool.name,
      label: tool.label ?? tool.name,
      description: tool.description,
      // The pinned SDK validator needs an object schema; preserve boolean-schema semantics.
      parameters:
        typeof tool.parameters === 'boolean'
          ? tool.parameters
            ? {}
            : { not: {} }
          : tool.parameters,
      executionMode: 'sequential' as const,
      execute: async (
        id: string,
        args: unknown,
        toolSignal?: AbortSignal,
        update?: (partial: NativeToolResult) => void,
      ): Promise<NativeToolResult> => {
        toolCalls++;
        const combined = toolSignal ? AbortSignal.any([toolSignal, turnSignal]) : turnSignal;
        const previousFailure = ports.failure();
        if (previousFailure || combined.aborted || ports.closed()) {
          return {
            ...nativeToolFailure(previousFailure ?? runtimeAbortError(combined)),
            terminate: true,
          };
        }
        if (toolCalls > limit) {
          const error = new PiRunError(
            'TOOL_CALL_LIMIT',
            'Configured tool-call budget reached',
            429,
          );
          ports.rememberFailure(error);
          return { ...nativeToolFailure(error), terminate: true };
        }
        try {
          const safeArgs = ports.sanitize(args);
          // Projection itself is a trusted callback; cancellation is rechecked before execution.
          combined.throwIfAborted();
          if (ports.closed())
            return { ...nativeToolFailure({ code: 'CANCELLED' }), terminate: true };
          const query =
            tool.name === 'research_market'
              ? TASK_INPUT_SCHEMAS.research_market.safeParse(safeArgs)
              : null;
          const data = query?.success ? query.data : null;
          const key =
            data?.companyBrief &&
            !data.symbols.length &&
            !data.fileIds.length &&
            !data.inspectEventFiles &&
            Object.keys(data).every((k) =>
              ['companyBrief', 'question', 'symbols', 'fileIds', 'inspectEventFiles'].includes(k),
            )
              ? JSON.stringify([
                  data.companyBrief.symbol,
                  data.companyBrief.view,
                  data.companyBrief.cik ?? null,
                ])
              : null;
          const previous = key ? filings.get(key) : undefined;
          if (previous) return structuredClone(previous);
          executedToolCalls++;
          const result = await untilRuntimeAbort(
            tool.execute(id, safeArgs, combined, (partial) => {
              if (ports.closed() || combined.aborted) return;
              let parsed;
              try {
                parsed = NativeToolResultSchema.safeParse(ports.sanitize(partial));
              } catch {
                return;
              }
              // Malformed progress is not a final outcome; callback failures still reach the tool.
              if (parsed.success && !ports.closed() && !combined.aborted) update?.(parsed.data);
            }),
            combined,
          );
          if (ports.closed())
            return { ...nativeToolFailure({ code: 'CANCELLED' }), terminate: true };
          const parsed = NativeToolResultSchema.safeParse(ports.sanitize(result));
          if (!parsed.success) return nativeToolFailure({ code: 'INVALID_TOOL_RESULT' });
          if (parsed.data.isError) {
            const task = TaskResultSchema.safeParse(parsed.data.details);
            if (task.success && task.data.task === tool.name && task.data.status === 'BLOCKED') {
              return parsed.data;
            }
            return nativeToolFailure(parsed.data.details);
          }
          if (key) {
            const receipt = TaskResultSchema.safeParse(parsed.data.details);
            if (
              receipt.success &&
              receipt.data.task === 'research_market' &&
              !receipt.data.effects.length &&
              (receipt.data.data?.filingReport || receipt.data.data?.publicEvents)
            )
              filings.set(key, structuredClone(parsed.data));
          }
          return parsed.data;
        } catch (error) {
          return {
            ...nativeToolFailure(error),
            ...(combined.aborted ? { terminate: true } : {}),
          };
        }
      },
    };
  });
  return { tools, usage: () => ({ toolCalls, executedToolCalls }) };
}

export interface NativeToolBridge {
  tools: Array<{
    name: string;
    label: string;
    description: string;
    parameters: ToolDefinition['parameters'];
    executionMode: 'sequential';
    execute(
      id: string,
      args: unknown,
      signal?: AbortSignal,
      update?: (partial: NativeToolResult) => void,
    ): Promise<NativeToolResult>;
  }>;
  usage(): { toolCalls: number; executedToolCalls: number };
}
