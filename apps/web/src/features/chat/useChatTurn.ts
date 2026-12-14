import { useEffect, useRef, useState } from 'react';
import { ChatJobMetadataSchema } from '../../../../../packages/contracts/src/chat-stream.ts';
import type { ChatJobMetadata } from '../../../../../packages/contracts/src/chat-stream.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ChatSchema } from '../../shared/models.ts';
import type { Chat } from '../../shared/models.ts';
import { emptyTurnView, visibleTurnView, observedTurnDisplay } from './turn-state.ts';
import { createTurnProjection } from './turn-projection.ts';

export function useChatTurn(
  client: ApiClient,
  chatId: string | undefined,
  scopes: readonly string[],
  onChat: (chat: Chat) => void,
): ChatTurnController {
  const [job, setJob] = useState<ChatJobMetadata | null>(null);
  const [view, setView] = useState(() => ({ binding: '', value: emptyTurnView() }));
  const [error, setError] = useState<unknown>(null);
  const [connected, setConnected] = useState(false);
  const [reconnect, setReconnect] = useState(0);
  const accepted = useRef({ binding: '', value: emptyTurnView() });
  const currentJob = useRef<ChatJobMetadata | null>(null);
  const changed = useRef(onChat);
  changed.current = onChat;
  const scopeKey = [...scopes].sort().join(',');
  const jobScope = useRef('');
  const savedScope = useRef(scopeKey);
  const active = job && job.chatId === chatId && jobScope.current === scopeKey ? job : null;
  const viewBinding = JSON.stringify([chatId ?? null, active?.turnId ?? null, scopeKey]);
  useEffect(() => {
    setJob(null);
    currentJob.current = null;
    setView({ binding: '', value: emptyTurnView() });
    accepted.current = { binding: '', value: emptyTurnView() };
    setError(null);
    if (!chatId) return;
    const controller = new AbortController();
    void client
      .get(
        `/api/chats/${encodeURIComponent(chatId)}/turns/current?allowedScopes=${encodeURIComponent(scopeKey)}`,
        ChatJobMetadataSchema.nullable(),
        controller.signal,
      )
      .then((value) => {
        if (!controller.signal.aborted) {
          jobScope.current = scopeKey;
          currentJob.current = value;
          setJob(value);
        }
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure);
      });
    return () => controller.abort();
  }, [client, chatId, scopeKey]);
  useEffect(() => {
    if (savedScope.current !== scopeKey) {
      savedScope.current = scopeKey;
      accepted.current = { binding: '', value: emptyTurnView() };
      setView({ binding: '', value: emptyTurnView() });
    }
    const turnId = active?.turnId;
    if (!chatId || !turnId) return;
    const controller = new AbortController();
    const projection = createTurnProjection({
      chatId,
      turnId,
      initial: visibleTurnView(accepted.current, viewBinding),
      onAccepted: (value) => {
        accepted.current = { binding: viewBinding, value };
      },
      onPaint: (value) => setView({ binding: viewBinding, value }),
    });
    // A reconnect may follow disposal before the previous animation frame painted.
    setView({ binding: viewBinding, value: projection.current() });
    setError(null);
    setConnected(true);
    void client
      .events(
        `/api/chats/${encodeURIComponent(chatId)}/turns/${encodeURIComponent(turnId)}/events?after=${projection.current().cursor}&allowedScopes=${encodeURIComponent(scopeKey)}`,
        (event) => {
          if (controller.signal.aborted) return;
          projection.accept(event);
        },
        controller.signal,
      )
      .then(async () => {
        if (controller.signal.aborted) return;
        projection.flush();
        const [metadata, authoritative] = await Promise.all([
          client.get(
            `/api/chats/${encodeURIComponent(chatId)}/turns/current?allowedScopes=${encodeURIComponent(scopeKey)}`,
            ChatJobMetadataSchema.nullable(),
            controller.signal,
          ),
          client.get(`/api/chats/${encodeURIComponent(chatId)}`, ChatSchema, controller.signal),
        ]);
        if (!controller.signal.aborted) {
          if (metadata?.turnId === turnId) {
            currentJob.current = metadata;
            setJob(metadata);
          }
          changed.current(authoritative);
        }
      })
      .catch((failure) => {
        if (!controller.signal.aborted) {
          projection.flush();
          setError(failure);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setConnected(false);
      });
    return () => {
      controller.abort();
      projection.dispose();
      setConnected(false);
    };
  }, [client, chatId, active?.turnId, scopeKey, reconnect, viewBinding]);
  async function begin(id: string, input: object): Promise<void> {
    const next = await client.write(
      `/api/chats/${encodeURIComponent(id)}/turns`,
      { ...input, requestId: crypto.randomUUID() },
      ChatJobMetadataSchema,
    );
    accepted.current = { binding: '', value: emptyTurnView() };
    setView({ binding: '', value: emptyTurnView() });
    jobScope.current = scopeKey;
    currentJob.current = next;
    setJob(next);
  }
  async function cancel(): Promise<void> {
    const target = currentJob.current;
    if (!target) return;
    const next = await client.write(
      `/api/chats/${encodeURIComponent(target.chatId)}/turns/${encodeURIComponent(target.turnId)}/cancel`,
      {},
      ChatJobMetadataSchema,
    );
    jobScope.current = scopeKey;
    currentJob.current = next;
    setJob(next);
    setReconnect((value) => value + 1);
  }
  async function recover(): Promise<void> {
    const target = currentJob.current;
    if (!target) return;
    const next = await client.write(
      `/api/chats/${encodeURIComponent(target.chatId)}/turns/${encodeURIComponent(target.turnId)}/recover`,
      { expectedRevision: target.revision, allowedScopes: [...scopes] },
      ChatJobMetadataSchema,
    );
    jobScope.current = scopeKey;
    currentJob.current = next;
    setJob(next);
    setReconnect((value) => value + 1);
  }
  return {
    job: active,
    display: active ? observedTurnDisplay(active, visibleTurnView(view, viewBinding)) : null,
    view: visibleTurnView(view, viewBinding),
    error,
    connected,
    running: active !== null && ['QUEUED', 'RUNNING'].includes(active.status),
    begin,
    cancel,
    recover,
    reconnect: () => setReconnect((value) => value + 1),
  };
}

export type ChatTurnController = {
  job: ChatJobMetadata | null;
  display: Pick<ChatJobMetadata, 'status' | 'failureCode'> | null;
  view: ReturnType<typeof emptyTurnView>;
  error: unknown;
  connected: boolean;
  running: boolean;
  begin(id: string, input: object): Promise<void>;
  cancel(): Promise<void>;
  recover(): Promise<void>;
  reconnect(): void;
};
