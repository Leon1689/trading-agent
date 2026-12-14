import {
  trackHostOperation,
  createCompatibilityLifetime,
  attachCompatibilityHost,
} from '../../application/src/compatibility-lifetime.ts';
import type { ActiveHostOperations } from '../../application/src/compatibility-lifetime.ts';
import type { TaskToolDefinition } from '../../contracts/src/task-tool.ts';

export interface CompatibilityToolHost {
  effect(setup: () => unknown, description: string): unknown;
  tools: {
    register(tool: {
      name: string;
      description: string;
      parameters: Record<string, unknown>;
      output: {
        schema: Record<string, unknown>;
        render(args: unknown, value: unknown): { type: 'text'; text: string }[];
      };
      execute(args: unknown, context: { signal: AbortSignal }): Promise<unknown>;
      presentCall(): { card: 'generic'; title: string; kind: 'read' };
    }): unknown;
  };
}
/** The optional host receives the same ten tasks, never a confirmation or generic operation tool. */
export function registerCompatibilityTaskTools(
  host: CompatibilityToolHost,
  tools: readonly TaskToolDefinition[],
  state: ActiveHostOperations,
  failure: (error: unknown) => unknown,
): void {
  for (const tool of tools) {
    const execute = tool.execute.bind(tool);
    const title = tool.label;
    host.effect(
      () =>
        host.tools.register({
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
          output: {
            schema: { type: 'object', additionalProperties: true },
            render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
          },
          async execute(args, context) {
            try {
              const result = await trackHostOperation(state, () => {
                const signal = AbortSignal.any([context.signal, state.shutdown.signal]);
                signal.throwIfAborted();
                return execute('compatibility-task', args, signal);
              });
              context.signal.throwIfAborted();
              state.shutdown.signal.throwIfAborted();
              if (result.isError)
                return {
                  error:
                    'error' in result.details
                      ? result.details.error
                      : {
                          code: 'TASK_BLOCKED',
                          message: 'Task blocked by its requirements.',
                          details: result.details,
                        },
                };
              return { result: result.details };
            } catch (error) {
              return { error: failure(error) };
            }
          },
          presentCall: () => ({ card: 'generic', title, kind: 'read' }),
        }),
      `trading-workbench: ${tool.name}`,
    );
  }
}

export interface CompatibilityAgentHost extends CompatibilityToolHost {
  systemPrompt: {
    section(input: { name: string; order: number; interpolate: false; text: string }): unknown;
  };
}
export async function mountCompatibilityAgent(
  host: CompatibilityAgentHost,
  ports: {
    tools(signal: AbortSignal): readonly TaskToolDefinition[];
    guide: string;
    failure(error: unknown): unknown;
    closeService(): void | Promise<void>;
    closeLedger(): void | Promise<void>;
  },
): Promise<void> {
  const lifetime = createCompatibilityLifetime(ports);
  await attachCompatibilityHost(lifetime, () => {
    host.effect(() => lifetime.close, 'trading-workbench-tools: close storage');
    registerCompatibilityTaskTools(
      host,
      ports.tools(lifetime.state.shutdown.signal),
      lifetime.state,
      ports.failure,
    );
    host.systemPrompt.section({
      name: 'trading-workbench:guide',
      order: 110,
      interpolate: false,
      text: ports.guide,
    });
  });
}
