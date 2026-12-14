import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import {
  NATIVE_BRIDGE,
  NativeHistoryScopesSchema,
  parseNativeBridgeReply,
  parseNativeBridgeMessage,
} from '../../contracts/src/native-ipc.ts';
import type { NativeBridgeReply } from '../../contracts/src/native-ipc.ts';
import {
  COMPUTER_TOOL_GRANTS,
  ComputerToolNameSchema,
} from '../../contracts/src/computer-execution.ts';
import { NativeToolResultSchema } from '../../contracts/src/native-tool-result.ts';
import type { NativeToolResult } from '../../contracts/src/native-tool-result.ts';

type Initialization = Extract<NativeBridgeReply, { type: 'init' }>;
export interface ChildBridgePorts {
  send(message: NonNullable<ReturnType<typeof parseNativeBridgeMessage>>): void;
  onMessage(receive: (message: unknown) => void): () => void;
  onDisconnect(close: () => void): () => void;
  newId(): string;
  hasCredential(name: string): boolean;
}
function failed(text: string): NativeToolResult {
  return { content: [{ type: 'text', text }], details: undefined, isError: true };
}

/** Official extension with only an IPC transport and the selected environment-key presence test. */
export async function registerNativeChildBridge(
  pi: ExtensionAPI,
  ports: ChildBridgePorts,
): Promise<{ close: () => void }> {
  const pending = new Map<string, (result: NativeToolResult) => void>();
  const transports: Array<() => void> = [];
  const hooks: Array<() => void> = [];
  let closed = false;
  let initialized = false;
  let resolveInit: (value: Initialization) => void = () => {};
  let rejectInit: (error: Error) => void = () => {};
  const initial = new Promise<Initialization>((resolve, reject) => {
    resolveInit = resolve;
    rejectInit = reject;
  });
  // A synchronous transport failure must not leave an unobserved rejected initialization.
  void initial.catch(() => {});
  const deadline = setTimeout(() => {
    rejectInit(Error('Native IPC initialization timed out'));
    disconnect();
  }, 30_000);
  deadline.unref();
  function disconnect(): void {
    if (closed) return;
    closed = true;
    clearTimeout(deadline);
    if (!initialized) rejectInit(Error('Native IPC disconnected before initialization'));
    for (const settle of [...pending.values()]) settle(failed('Session closed'));
    pending.clear();
    for (const release of transports.splice(0)) release();
  }
  function close(): void {
    disconnect();
    for (const release of hooks.splice(0)) release();
  }
  function ownTransport(release: () => void): void {
    if (closed) release();
    else transports.push(release);
  }
  function send(message: NonNullable<ReturnType<typeof parseNativeBridgeMessage>>): boolean {
    if (closed) return false;
    try {
      ports.send(message);
      return true;
    } catch {
      disconnect();
      return false;
    }
  }
  const receive = (input: unknown): void => {
    if (
      closed ||
      !input ||
      typeof input !== 'object' ||
      !('bridge' in input) ||
      input.bridge !== NATIVE_BRIDGE
    )
      return;
    const message = parseNativeBridgeReply(input);
    if (!message) {
      disconnect();
      return;
    }
    if (message.type === 'init') {
      if (initialized) return;
      if (new Set(message.tools.map((tool) => tool.name)).size !== message.tools.length) {
        disconnect();
        return;
      }
      initialized = true;
      clearTimeout(deadline);
      resolveInit(message);
      return;
    }
    const settle = pending.get(message.id);
    if (!settle) return;
    try {
      settle(NativeToolResultSchema.parse(message.result));
    } catch {
      settle(failed('Invalid tool result'));
    }
  };
  try {
    ownTransport(ports.onMessage(receive));
    ownTransport(ports.onDisconnect(disconnect));
    send({ bridge: NATIVE_BRIDGE, type: 'ready' });
    const { tools, scopes, policy, modelAuth } = await initial;
    if (closed) throw Error('Native IPC closed');
    const required = (context: ExtensionContext): string[] => [
      ...new Set(
        context.sessionManager
          .getBranch()
          .filter((entry) => entry.type === 'custom' && entry.customType === 'trading.scope.v1')
          .flatMap((entry) =>
            entry.type === 'custom'
              ? NativeHistoryScopesSchema.parse(entry.data).privateScopes
              : [],
          ),
      ),
    ];
    hooks.push(
      pi.on('input', (_event, context) => {
        if (closed) {
          context.ui.notify('Trading IPC is closed. Restart the native entry.', 'error');
          return { action: 'handled' };
        }
        let historical: string[];
        try {
          historical = required(context);
        } catch {
          context.ui.notify(
            'Historical trading scopes are invalid; review the session before continuing.',
            'error',
          );
          return { action: 'handled' };
        }
        const missing = historical.filter((scope) => !scopes.includes(scope));
        if (missing.length) {
          context.ui.notify(
            'Restore historical scopes or open a new session: ' + missing.join(', '),
            'error',
          );
          return { action: 'handled' };
        }
        pi.appendEntry('trading.scope.v1', {
          privateScopes: [
            ...new Set([
              ...historical,
              ...scopes.filter(
                (scope) => !['compute', 'market', 'predict', 'researchWrite'].includes(scope),
              ),
            ]),
          ],
        });
        return { action: 'continue' };
      }),
    );
    hooks.push(
      pi.on('before_agent_start', (event) => {
        send({ bridge: NATIVE_BRIDGE, type: 'turn' });
        return { systemPrompt: event.systemPrompt + '\n\n' + policy };
      }),
    );
    hooks.push(pi.on('session_shutdown', close));
    if (modelAuth?.provider && modelAuth.apiKeyEnv && ports.hasCredential(modelAuth.apiKeyEnv))
      pi.registerProvider(modelAuth.provider, { apiKey: '$' + modelAuth.apiKeyEnv });
    for (const tool of tools) {
      const native = ComputerToolNameSchema.safeParse(tool.name);
      pi.registerTool({
        ...tool,
        ...(native.success
          ? {
              defaultActive:
                ['read', 'bash', 'edit', 'write'].includes(native.data) &&
                scopes.includes(COMPUTER_TOOL_GRANTS[native.data]),
            }
          : {}),
        executionMode: 'sequential',
        execute: async (_id, args, signal) => {
          if (closed) return failed('Session closed');
          if (signal?.aborted) return failed('Cancelled');
          const id = ports.newId();
          const request = parseNativeBridgeMessage({
            bridge: NATIVE_BRIDGE,
            type: 'tool',
            id,
            name: tool.name,
            args,
          });
          if (!request || pending.has(id)) return failed('Invalid tool request');
          return await new Promise<NativeToolResult>((resolve) => {
            const settle = (result: NativeToolResult): void => {
              pending.delete(id);
              signal?.removeEventListener('abort', abort);
              resolve(result);
            };
            const abort = (): void => {
              settle(failed('Cancelled'));
              send({ bridge: NATIVE_BRIDGE, type: 'cancel', id });
            };
            pending.set(id, settle);
            signal?.addEventListener('abort', abort, { once: true });
            if (signal?.aborted) abort();
            else send(request);
          });
        },
      });
    }

    return { close };
  } catch (error) {
    disconnect();
    throw error;
  }
  // Do not replace the CLI active-tool list: builtins, MCP and user extensions retain ownership.
}
