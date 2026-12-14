import type { AgentTool } from '@earendil-works/pi-agent-core';
import type { CompatibilityToolInput } from './compatibility-turn-input.ts';
import { NativeToolResultSchema } from '../../contracts/src/native-tool-result.ts';
import {
  compatibilityToolFailure,
  runtimeAbortError,
  untilRuntimeAbort,
} from './runtime-support.ts';

/** Wrap only capabilities selected by the host; no service, provider or approval port is available. */
export function compatibilityTools(
  inputs: readonly CompatibilityToolInput[],
  turnSignal: AbortSignal,
  ports: {
    closed(): boolean;
    sanitize(value: unknown): unknown;
    didExecute(): void;
  },
): AgentTool[] {
  return inputs.map((input) => {
    const definition = { ...input };
    return {
      ...definition,
      name: definition.name,
      label: definition.label ?? definition.name,
      description: definition.description,
      parameters: definition.parameters,
      executionMode: 'sequential',
      async execute(id, args, signal, update) {
        const combined = signal ? AbortSignal.any([signal, turnSignal]) : turnSignal;
        if (ports.closed() || combined.aborted)
          return { ...compatibilityToolFailure(runtimeAbortError(combined)), terminate: true };
        ports.didExecute();
        try {
          const result = await untilRuntimeAbort(
            definition.execute(id, args, combined, (partial) => {
              if (ports.closed() || combined.aborted) return;
              let parsed;
              try {
                parsed = NativeToolResultSchema.safeParse(ports.sanitize(partial));
              } catch {
                return;
              }
              if (parsed.success && !ports.closed() && !combined.aborted) update?.(parsed.data);
            }),
            combined,
          );
          if (ports.closed() || combined.aborted)
            return { ...compatibilityToolFailure(runtimeAbortError(combined)), terminate: true };
          const parsed = NativeToolResultSchema.safeParse(ports.sanitize(result));
          return parsed.success
            ? parsed.data
            : compatibilityToolFailure({ code: 'INVALID_TOOL_RESULT' });
        } catch (error) {
          return {
            ...compatibilityToolFailure(error),
            ...(combined.aborted ? { terminate: true } : {}),
          };
        }
      },
    };
  });
}
