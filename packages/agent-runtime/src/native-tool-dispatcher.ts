import {
  NATIVE_BRIDGE,
  NativeBridgeConfigurationSchema,
  NativeBridgeReplySchema,
  NativeToolDescriptorSchema,
  nativeInvocationId,
  parseNativeBridgeMessage,
} from '../../contracts/src/native-ipc.ts';
import type { NativeBridgeReply } from '../../contracts/src/native-ipc.ts';
import { ComputerToolResultSchema } from '../../contracts/src/computer-execution.ts';

interface NativeTool {
  name: string;
  execute(id: string, input: unknown, signal: AbortSignal): Promise<unknown>;
  [key: string]: unknown;
}
interface DispatcherPorts {
  tools: readonly NativeTool[];
  configuration: unknown;
  signal: AbortSignal;
  send(reply: NativeBridgeReply): void;
}

function publicFailureCode(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string' &&
    /^[A-Z][A-Z0-9_]{0,63}$/.test(error.code)
  )
    return error.code;
  return 'TOOL_FAILED';
}

/** Parent-side orchestration only: no process, credential, repository or order-submission ports. */
export function createNativeToolDispatcher(ports: DispatcherPorts): {
  receive: (input: unknown) => Promise<void>;
  close: () => void;
} {
  const config = NativeBridgeConfigurationSchema.parse(ports.configuration);
  const tools = new Map<string, NativeTool>();
  const descriptors = ports.tools.map((tool) => {
    if (tools.has(tool.name)) throw new Error('Native tool names must be unique.');
    // Retain the original execute binding while isolating the registered descriptor from mutation.
    tools.set(tool.name, { ...tool });
    const { execute: _execute, ...descriptor } = tool;
    return NativeToolDescriptorSchema.parse(JSON.parse(JSON.stringify(descriptor)));
  });
  const running = new Map<string, { controller: AbortController; replied: boolean }>();
  let calls = 0;
  let closed = false;
  const send = (reply: NativeBridgeReply): void => {
    if (closed || ports.signal.aborted) return;
    try {
      ports.send(NativeBridgeReplySchema.parse(reply));
    } catch {
      // IPC can disconnect between the connected check and send. Never leak a rejected event handler.
    }
  };
  const failure = (id: string, code: string): void =>
    send({
      bridge: NATIVE_BRIDGE,
      type: 'result',
      id,
      result: { content: [{ type: 'text', text: `Tool failed (${code})` }], isError: true },
    });
  const close = (): void => {
    if (closed) return;
    closed = true;
    ports.signal.removeEventListener('abort', close);
    for (const invocation of running.values()) invocation.controller.abort();
  };
  ports.signal.addEventListener('abort', close, { once: true });
  if (ports.signal.aborted) close();

  const receive = async (input: unknown): Promise<void> => {
    if (closed || ports.signal.aborted) return;
    const message = parseNativeBridgeMessage(input);
    if (!message) {
      const id = nativeInvocationId(input);
      if (id && !running.has(id)) failure(id, 'INVALID_IPC_REQUEST');
      return;
    }
    switch (message.type) {
      case 'ready':
        send({
          bridge: NATIVE_BRIDGE,
          type: 'init',
          tools: descriptors,
          scopes: config.scopes,
          policy: config.policy,
          modelAuth: config.modelAuth,
        });
        return;
      case 'turn':
        // The official bridge emits this before each prompt. It is a usage budget, not authorization.
        calls = 0;
        return;
      case 'cancel': {
        const invocation = running.get(message.id);
        if (invocation && !invocation.replied) {
          invocation.replied = true;
          invocation.controller.abort();
          failure(message.id, 'CANCELLED');
        }
        return;
      }
      case 'tool':
        break;
    }
    // A duplicate must not replace cancellation ownership or resolve the original child's promise.
    if (running.has(message.id)) return;
    const tool = tools.get(message.name);
    if (!tool || ++calls > config.maxToolCalls || running.size >= config.maxToolCalls) {
      failure(message.id, 'CAPABILITY_DENIED');
      return;
    }
    const invocation = { controller: new AbortController(), replied: false };
    running.set(message.id, invocation);
    try {
      const result = await tool.execute(
        message.id,
        message.args,
        AbortSignal.any([ports.signal, invocation.controller.signal]),
      );
      if (!invocation.replied && !invocation.controller.signal.aborted) {
        const parsed = ComputerToolResultSchema.parse(result);
        send({ bridge: NATIVE_BRIDGE, type: 'result', id: message.id, result: parsed });
      }
    } catch (error) {
      if (!invocation.replied && !invocation.controller.signal.aborted)
        failure(message.id, publicFailureCode(error));
    } finally {
      running.delete(message.id);
    }
  };
  return { receive, close };
}
