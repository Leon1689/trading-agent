import type { ExtensionAPI, ToolDefinition } from '@earendil-works/pi-coding-agent';
import type { ComputerPolicy } from '../../contracts/src/computer-policy.ts';
import { COMPUTER_SCOPES } from '../../contracts/src/computer-policy.ts';
import type { TaskToolDefinition } from '../../contracts/src/task-tool.ts';
import type { prepareNativeExtension } from '../../permissions/src/native-extension-config.ts';
import { NativeHistoryScopesSchema } from '../../contracts/src/native-ipc.ts';
import type { createNativeComputerTools } from './computer-tools.ts';
import { TRADING_SYSTEM_POLICY } from './native-session-runtime.ts';

type Prepared = ReturnType<typeof prepareNativeExtension>;
interface ExtensionService {
  modelTools(scopes: readonly string[]): TaskToolDefinition[];
  close(): void | Promise<void>;
}
export interface NativeExtensionBindings {
  prepare(): Prepared | null;
  defaultComputer: ComputerPolicy;
  createService(input: Pick<Prepared, 'path' | 'config'>): ExtensionService;
  calculationTools(): TaskToolDefinition[];
  computerTools(
    policy: ComputerPolicy,
    scopes: readonly string[],
  ): ReturnType<typeof createNativeComputerTools>;
}
/** Original ExtensionAPI remains authoritative. No active-tool replacement or execution capability. */
export async function registerTradingExtension(
  pi: ExtensionAPI,
  bindings: NativeExtensionBindings,
): Promise<void> {
  const prepared = bindings.prepare();
  const allowedScopes: readonly string[] = prepared?.allowedScopes ?? ['compute'];
  const computerScopes: readonly string[] = prepared?.computerScopes ?? [];
  const computer = prepared?.computer ?? bindings.defaultComputer;
  const service = prepared ? bindings.createService(prepared) : undefined;
  let closed = false;
  const releases: (() => void)[] = [];
  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => {
    if (closing) return closing;
    closed = true;
    closing = Promise.resolve().then(async () => {
      const errors: unknown[] = [];
      for (const release of releases.splice(0)) {
        try {
          release();
        } catch (error) {
          errors.push(error);
        }
      }
      try {
        await service?.close();
      } catch (error) {
        errors.push(error);
      }
      if (errors.length) throw new AggregateError(errors, 'Extension cleanup failed');
    });
    return closing;
  };
  try {
    for (const tool of service ? service.modelTools(allowedScopes) : bindings.calculationTools())
      pi.registerTool(tool);
    for (const tool of bindings.computerTools(computer, computerScopes)) {
      const scope =
        tool.name === 'read' ? 'localRead' : tool.name === 'bash' ? 'shell' : 'localWrite';
      const definition: ToolDefinition = {
        ...tool,
        defaultActive: computerScopes.includes(scope),
        execute: async (id, args, signal) => {
          const result = await tool.execute(id, args, signal);
          return { ...result, details: result.details ?? {} };
        },
      };
      pi.registerTool(definition);
    }
    releases.push(
      pi.on('input', (_event, ctx) => {
        if (closed) return { action: 'handled' };
        const grants = [...allowedScopes, ...computerScopes];
        const privateScopes: readonly string[] = [
          'broker',
          'files',
          'portfolio',
          'ledger',
          ...COMPUTER_SCOPES,
        ];
        let historyScopes: string[];
        try {
          historyScopes = [
            ...new Set(
              ctx.sessionManager
                .getBranch()
                .filter(
                  (entry) => entry.type === 'custom' && entry.customType === 'trading.scope.v1',
                )
                .flatMap((entry) =>
                  entry.type === 'custom'
                    ? NativeHistoryScopesSchema.parse(entry.data).privateScopes
                    : [],
                ),
            ),
          ];
        } catch {
          ctx.ui.notify(
            'Private scope history is invalid. Preserve the session and review it before continuing.',
            'error',
          );
          return { action: 'handled' };
        }
        const missing = historyScopes.filter((scope) => !grants.includes(scope));
        if (missing.length) {
          ctx.ui.notify(
            `This native session contains private context requiring: ${missing.join(', ')}. Restore the explicit config scopes or start a clean session.`,
            'error',
          );
          return { action: 'handled' };
        }
        pi.appendEntry('trading.scope.v1', {
          privateScopes: [
            ...new Set([
              ...historyScopes,
              ...grants.filter((scope) => privateScopes.includes(scope)),
            ]),
          ],
        });
        return { action: 'continue' };
      }),
    );
    releases.push(
      pi.on('before_agent_start', (event) => ({
        systemPrompt: `${event.systemPrompt}\n\n${TRADING_SYSTEM_POLICY}\nAllowed trading scopes: ${allowedScopes.join(', ')}. Computer scopes: ${computerScopes.join(', ')}.`,
      })),
    );
    releases.push(pi.on('session_shutdown', close));
  } catch (error) {
    try {
      await close();
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], 'Extension registration and cleanup failed', {
        cause: error,
      });
    }
    throw error;
  }
}
