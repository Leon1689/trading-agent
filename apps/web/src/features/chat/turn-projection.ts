import type { ChatStreamEvent } from '../../../../../packages/contracts/src/chat-stream.ts';
import { nextPaint } from '../../shared/next-paint.ts';
import type { PaintScheduler } from '../../shared/next-paint.ts';
import { applyTurnEvent } from './turn-state.ts';
import type { TurnView } from './turn-state.ts';

interface ProjectionOptions {
  chatId: string;
  turnId: string;
  initial: TurnView;
  onAccepted: (view: TurnView) => void;
  onPaint: (view: TurnView) => void;
  schedule?: PaintScheduler;
}

/** Reduce every event before advancing its cursor. Only React presentation is coalesced. */
export function createTurnProjection(options: ProjectionOptions): {
  accept(event: ChatStreamEvent): void;
  current: () => TurnView;
  flush: () => void;
  dispose(): void;
} {
  let view = options.initial;
  let disposed = false;
  let dirty = false;
  let pending: { cancel: (() => void) | null } | null = null;
  const schedule = options.schedule ?? nextPaint;

  function cancelPaint(): void {
    const previous = pending;
    pending = null;
    previous?.cancel?.();
  }

  function flush(): void {
    cancelPaint();
    if (disposed || !dirty) return;
    dirty = false;
    options.onPaint(view);
  }

  function deferPaint(): void {
    if (pending) return;
    const ticket: { cancel: (() => void) | null } = { cancel: null };
    pending = ticket;
    const cancel = schedule(() => {
      if (pending !== ticket || disposed) return;
      flush();
    });
    // An injected scheduler may already have run; it must not leave a stale pending ticket.
    if (pending === ticket) ticket.cancel = cancel;
    else cancel();
  }

  return {
    accept(event: ChatStreamEvent): void {
      if (disposed) return;
      const next = applyTurnEvent(view, event, options.chatId, options.turnId);
      if (next === view) return;
      view = next;
      options.onAccepted(view);
      dirty = true;
      if (event.type === 'chat.turn.delta') deferPaint();
      else flush();
    },
    current: (): TurnView => view,
    flush,
    dispose(): void {
      disposed = true;
      dirty = false;
      cancelPaint();
    },
  };
}
