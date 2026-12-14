import type { AgentSession } from '@earendil-works/pi-coding-agent';
import { emptyUsage, PiRunError, runtimeAbortError, untilRuntimeAbort } from './runtime-support.ts';

type Listener = Parameters<AgentSession['agent']['subscribe']>[0];
type Event = Parameters<Listener>[0];
interface RelayPorts {
  closed(): boolean;
  sanitize(value: unknown): unknown;
  emit?: (event: unknown) => unknown | PromiseLike<unknown>;
  stop(error: PiRunError): void;
}
const tokenFields = ['input', 'output', 'cacheRead', 'cacheWrite', 'totalTokens'] as const;
const costFields = ['input', 'output', 'cacheRead', 'cacheWrite', 'total'] as const;
const forwarded = new Set([
  'agent_start',
  'message_end',
  'message_update',
  'tool_execution_start',
  'tool_execution_end',
  'agent_end',
]);

/** Awaited by AgentCore, so audit persistence is part of the actual loop. */
export function createNativeEventRelay(signal: AbortSignal, ports: RelayPorts): NativeEventRelay {
  const usage = emptyUsage();
  async function receive(event: Event): Promise<void> {
    if (ports.closed()) return;
    if (event.type === 'message_end' && event.message.role === 'assistant') {
      const observed = event.message.usage;
      for (const key of tokenFields)
        if (Number.isFinite(observed?.[key])) usage[key] += observed[key];
      for (const key of costFields)
        if (Number.isFinite(observed?.cost?.[key])) usage.cost[key] += observed.cost[key];
    }
    if (!ports.emit || signal.aborted || !forwarded.has(event.type)) return;
    if (event.type === 'message_update' && event.assistantMessageEvent.type !== 'text_delta')
      return;
    try {
      const projected = ports.sanitize(
        event.type === 'message_update'
          ? {
              type: event.type,
              assistantMessageEvent: {
                type: 'text_delta',
                delta:
                  event.assistantMessageEvent.type === 'text_delta'
                    ? event.assistantMessageEvent.delta
                    : '',
              },
            }
          : event,
      );
      // A projection callback may close/cancel the host; do not start a late persistence call.
      if (ports.closed() || signal.aborted) return;
      await untilRuntimeAbort(ports.emit(projected), signal);
    } catch {
      ports.stop(
        signal.aborted
          ? runtimeAbortError(signal)
          : new PiRunError(
              'AUDIT_FAILURE',
              'Research trace persistence failed; this turn was stopped',
              500,
            ),
      );
    }
  }
  return { receive, usage: () => ({ ...usage, cost: { ...usage.cost } }) };
}

export interface NativeEventRelay {
  receive(event: Event): Promise<void>;
  usage(): ReturnType<typeof emptyUsage>;
}
