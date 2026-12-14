import type { AgentSession } from '@earendil-works/pi-coding-agent';
import { z } from 'zod';
import { PiRunError, runtimeAbortError, untilRuntimeAbort } from './runtime-support.ts';

type OwnedSession = Pick<AgentSession, 'dispose'> & {
  agent: Pick<AgentSession['agent'], 'abort' | 'waitForIdle'>;
};

/** Own one turn's cancellation and SDK resources; no trade, persistence or permission ports. */
export function createNativeTurnLifecycle(
  timeoutMs: number,
  externalSignal?: AbortSignal,
): NativeTurnLifecycle {
  const timeout = z.number().int().min(1).max(3600000).parse(timeoutMs);
  const controller = new AbortController();
  let failure: PiRunError | undefined;
  let closed = false;
  let acquiring = false;
  let session: OwnedSession | undefined;
  let unsubscribe: (() => void) | undefined;

  function stop(error: PiRunError): void {
    if (closed) return;
    failure ??= error;
    if (!controller.signal.aborted) controller.abort(failure);
    session?.agent.abort();
  }
  function cancel(): void {
    stop(new PiRunError('CANCELLED', 'The research turn was cancelled', 499));
  }
  const timer = setTimeout(
    () => stop(new PiRunError('TIMEOUT', 'The research turn exceeded its configured timeout', 504)),
    timeout,
  );
  externalSignal?.addEventListener('abort', cancel, { once: true });
  if (externalSignal?.aborted) cancel();

  function assertOpen(): void {
    if (controller.signal.aborted) throw runtimeAbortError(controller.signal);
    if (closed) throw new PiRunError('CANCELLED', 'The research turn is closed', 499);
  }

  async function acquire<T extends { session: OwnedSession }>(
    start: () => T | PromiseLike<T>,
  ): Promise<T> {
    assertOpen();
    if (acquiring || session)
      throw new PiRunError('PI_RUNTIME_ERROR', 'A turn already owns a native session', 500);
    acquiring = true;
    // Observe creation even after the caller's cancelled wait has settled. A late SDK session
    // must never become active or survive as an orphan with listeners/cache warming attached.
    const pending = Promise.resolve()
      .then(() => {
        assertOpen();
        return start();
      })
      .then((result) => {
        if (closed || controller.signal.aborted) {
          try {
            result.session.agent.abort();
          } finally {
            result.session.dispose();
          }
          throw runtimeAbortError(controller.signal);
        }
        session = result.session;
        return result;
      });
    try {
      return await untilRuntimeAbort(pending, controller.signal);
    } finally {
      acquiring = false;
    }
  }

  function subscribe(start: () => () => void): void {
    assertOpen();
    if (unsubscribe)
      throw new PiRunError('PI_RUNTIME_ERROR', 'A turn already owns an event subscription', 500);
    const release = start();
    if (closed || controller.signal.aborted) release();
    else unsubscribe = release;
  }

  async function drainOnAbort(): Promise<void> {
    if (controller.signal.aborted && session) {
      session.agent.abort();
      await session.agent.waitForIdle();
    }
  }

  function close(): void {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', cancel);
    if (acquiring && !controller.signal.aborted)
      controller.abort(new PiRunError('CANCELLED', 'The research turn is closed', 499));
    const release = unsubscribe;
    unsubscribe = undefined;
    const owned = session;
    session = undefined;
    try {
      release?.();
    } finally {
      owned?.dispose();
    }
  }

  return {
    signal: controller.signal,
    failure: () => failure,
    closed: () => closed,
    rememberFailure(error: PiRunError): void {
      if (!closed) failure ??= error;
    },
    stop,
    acquire,
    subscribe,
    drainOnAbort,
    close,
  };
}

export type NativeTurnLifecycle = {
  signal: AbortSignal;
  failure: () => PiRunError | undefined;
  closed: () => boolean;
  rememberFailure(error: PiRunError): void;
  stop: (error: PiRunError) => void;
  acquire: <T extends { session: OwnedSession }>(start: () => T | PromiseLike<T>) => Promise<T>;
  subscribe: (start: () => () => void) => void;
  drainOnAbort: () => Promise<void>;
  close: () => void;
};
