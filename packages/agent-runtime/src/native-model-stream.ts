import type { ModelRuntime } from '@earendil-works/pi-coding-agent';
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai/utils/event-stream';
import {
  emptyUsage,
  PiRunError,
  resolveNativeRunnerConfig,
  runtimeAbortError,
} from './runtime-support.ts';

type NativeStream = ModelRuntime['streamSimple'];
type Model = Parameters<NativeStream>[0];
type Context = Parameters<NativeStream>[1];
type Options = NonNullable<Parameters<NativeStream>[2]>;
type Stream = ReturnType<NativeStream>;
type Message = Awaited<ReturnType<Stream['result']>>;
type Event = Parameters<Stream['push']>[0];
type Configuration = Extract<ReturnType<typeof resolveNativeRunnerConfig>, { enabled: true }>;

export interface NativeModelStreamPorts {
  transport(model: Model, context: Context, options: Options): Stream | PromiseLike<Stream>;
  finishResearch?(context: Context, sessionId: string | undefined): boolean;
  projectContext(context: Context, requestSessionId: string | undefined): Context;
  sanitizeEvent(event: Event): Event;
  sanitizeMessage(message: Message): Message;
  failure(): PiRunError | undefined;
  rememberFailure(error: PiRunError): void;
  compactionEnabled(): boolean;
  providerRetries(): number;
}

function errorMessage(model: Model, error: PiRunError): Message {
  return {
    role: 'assistant',
    content: [],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: emptyUsage(),
    stopReason: ['CANCELLED', 'TIMEOUT'].includes(error.code) ? 'aborted' : 'error',
    errorMessage: error.message,
    timestamp: Date.now(),
  };
}

function providerError(event: Extract<Event, { type: 'error' }>): PiRunError {
  const raw = String(event.error?.errorMessage ?? '');
  const hint = /context.{0,30}(length|window|limit)|too many tokens/i.test(raw)
    ? 'context length exceeded'
    : /429|rate.?limit/i.test(raw)
      ? 'rate limit (429)'
      : /overload|50[0234]|server error|timeout|timed out/i.test(raw)
        ? 'server error (503)'
        : 'provider request failed';
  return new PiRunError(
    event.reason === 'aborted' ? 'CANCELLED' : 'PROVIDER_ERROR',
    hint + '; details redacted',
    502,
  );
}

/** One turn's model budget, cancellation and stream settlement; no session or execution ports. */
export function createNativeModelStream(
  configuration: Pick<Configuration, 'maxMessages' | 'maxModelCalls' | 'maxTokens' | 'timeoutMs'>,
  apiKey: string,
  turnSignal: AbortSignal,
  ports: NativeModelStreamPorts,
): { stream: NativeStream; calls(): number } {
  const settings = Object.freeze({
    maxMessages: configuration.maxMessages,
    maxModelCalls: configuration.maxModelCalls,
    maxTokens: configuration.maxTokens,
    timeoutMs: configuration.timeoutMs,
  });
  let modelCalls = 0;

  const stream: NativeStream = (model, context, options = {}) => {
    const output = createAssistantMessageEventStream();
    const combined = options.signal ? AbortSignal.any([options.signal, turnSignal]) : turnSignal;
    let settled = false;
    const removeListener = (): void => combined.removeEventListener('abort', abort);
    const finishError = (error: PiRunError): void => {
      if (settled) return;
      settled = true;
      removeListener();
      const message = errorMessage(model, error);
      output.push({
        type: 'error',
        reason: message.stopReason === 'aborted' ? 'aborted' : 'error',
        error: message,
      });
      output.end(message);
    };
    const abort = (): void => finishError(ports.failure() ?? runtimeAbortError(combined));
    const previousFailure = ports.failure();
    if (previousFailure) {
      finishError(previousFailure);
      return output;
    }
    if (combined.aborted) {
      abort();
      return output;
    }
    if (context.messages.length > settings.maxMessages && !ports.compactionEnabled()) {
      const error = new PiRunError(
        'CONTEXT_LIMIT',
        'Native context exceeds maxMessages; no history was silently removed',
        413,
      );
      ports.rememberFailure(error);
      finishError(error);
      return output;
    }
    if (modelCalls >= settings.maxModelCalls) {
      const error = new PiRunError('MODEL_CALL_LIMIT', 'Configured model-call budget reached', 429);
      ports.rememberFailure(error);
      finishError(error);
      return output;
    }
    modelCalls++;
    combined.addEventListener('abort', abort, { once: true });
    if (combined.aborted) abort();

    void (async () => {
      try {
        if (settled) return;
        const upstream = await ports.transport(
          model,
          ports.projectContext(context, options.sessionId),
          {
            ...options,
            // Reserve the last research call for an answer. This is a per-request SDK choice,
            // never a change to tool registration, session history or a future turn.
            ...(modelCalls === settings.maxModelCalls &&
            ports.finishResearch?.(context, options.sessionId)
              ? { toolChoice: 'none' as const }
              : {}),
            apiKey,
            env: {},
            identity: { attribution: null },
            maxTokens: Math.min(settings.maxTokens, model.maxTokens),
            timeoutMs: settings.timeoutMs,
            maxRetries: ports.providerRetries(),
            signal: combined,
          },
        );
        if (settled) return;
        for await (const event of upstream) {
          if (settled) return;
          if (event.type === 'error') {
            finishError(providerError(event));
            return;
          }
          const safeEvent = ports.sanitizeEvent(event);
          output.push(safeEvent);
          if (safeEvent.type === 'done') {
            settled = true;
            removeListener();
            output.end(safeEvent.message);
            return;
          }
        }
        if (!settled) {
          const rawResult = await upstream.result();
          if (settled) return;
          const result = ports.sanitizeMessage(rawResult);
          settled = true;
          removeListener();
          output.end(result);
        }
      } catch {
        finishError(
          new PiRunError('PROVIDER_ERROR', 'provider transport failed; details redacted', 502),
        );
      } finally {
        removeListener();
      }
    })();
    return output;
  };
  return { stream, calls: () => modelCalls };
}
