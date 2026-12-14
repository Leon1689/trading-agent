import type { SessionManager } from '@earendil-works/pi-coding-agent';
import {
  LegacyTranscriptSchema,
  LegacyTranscriptMessageSchema,
} from '../../contracts/src/legacy-transcript.ts';
import type { LegacyTranscriptMessage } from '../../contracts/src/legacy-transcript.ts';
import { privateSessionScopes } from './session-history.ts';
import { PI_FRAMEWORK, PiRunError } from './runtime-support.ts';

type History = Pick<
  SessionManager,
  'getBranch' | 'getEntries' | 'buildSessionContext' | 'appendCustomEntry' | 'appendMessage'
>;
interface PreparationInput {
  messages: unknown;
  scopes: readonly string[];
  privateScopes: readonly string[];
  maxMessages: number;
  compactionEnabled: boolean;
}
interface PreparationPorts {
  // Legacy envelopes intentionally remain distinct from validated current SDK messages.
  importMessage(message: LegacyTranscriptMessage): void;
  sanitize(value: unknown): unknown;
  now(): number;
}

/** Prepare history only. Recovery records unknown outcomes and never executes a tool. */
export function prepareNativeHistory(
  manager: History,
  input: PreparationInput,
  ports: PreparationPorts,
): void {
  const required = privateSessionScopes(manager);
  const missing = required.filter((scope) => !input.scopes.includes(scope));
  if (missing.length)
    throw new PiRunError(
      'HISTORY_SCOPE_REQUIRED',
      `This native session contains private context requiring: ${missing.join(', ')}`,
      403,
    );
  const entries = manager.getEntries();
  const imports =
    !entries.some((entry) => entry.type === 'custom' && entry.customType === 'trading.origin.v1') &&
    !entries.some((entry) => entry.type === 'message');
  if (imports) {
    const parsed = LegacyTranscriptSchema.safeParse(input.messages);
    if (!parsed.success) throw new PiRunError('INVALID_INPUT', 'Legacy transcript is invalid');
    if (parsed.data.length + 2 > input.maxMessages && !input.compactionEnabled)
      throw new PiRunError(
        'CONTEXT_LIMIT',
        'Legacy history exceeds the configured context limit',
        413,
      );
    // Validate and project the entire import before writing its origin marker or any message.
    const messages = parsed.data
      .filter((item) => item.role !== 'system')
      .map((item) => {
        const result = LegacyTranscriptMessageSchema.safeParse(
          ports.sanitize(structuredClone(item)),
        );
        if (!result.success)
          throw new PiRunError('INVALID_INPUT', 'Projected legacy transcript is invalid');
        return result.data;
      });
    manager.appendCustomEntry('trading.origin.v1', {
      source: parsed.data.length ? 'legacy-transcript' : 'native',
      importedMessages: parsed.data.length,
      framework: PI_FRAMEWORK,
    });
    for (const message of messages) ports.importMessage(message);
  }
  const context = manager.buildSessionContext().messages;
  const lastAssistantIndex = context.findLastIndex((item) => item.role === 'assistant');
  const last = context[lastAssistantIndex];
  const tail = context.slice(lastAssistantIndex + 1);
  const completed = new Set(
    tail.filter((item) => item.role === 'toolResult').map((item) => item.toolCallId),
  );
  const unresolved =
    last?.role === 'assistant' &&
    last.stopReason === 'toolUse' &&
    tail.every((item) => item.role === 'toolResult')
      ? last.content.filter((item) => item.type === 'toolCall' && !completed.has(item.id))
      : [];
  if (context.length + unresolved.length + 2 > input.maxMessages && !input.compactionEnabled)
    throw new PiRunError(
      'CONTEXT_LIMIT',
      'The native conversation exceeds maxMessages; export or explicitly start a new branch',
      413,
    );
  for (const call of unresolved) {
    if (call.type !== 'toolCall') continue;
    manager.appendMessage({
      role: 'toolResult',
      toolCallId: call.id,
      toolName: call.name,
      content: [
        {
          type: 'text',
          text: 'INTERRUPTED_TOOL_RESULT: Previous process ended before a result was recorded. Operation outcome is unknown. This recovery marker is not evidence of execution or failure; verify state before retrying.',
        },
      ],
      details: { code: 'INTERRUPTED_TOOL_RESULT', recovered: true, outcome: 'UNKNOWN' },
      isError: true,
      timestamp: ports.now(),
    });
  }
  manager.appendCustomEntry('trading.scope.v1', {
    privateScopes: [
      ...new Set([
        ...required,
        ...input.scopes.filter((scope) => input.privateScopes.includes(scope)),
      ]),
    ].sort(),
  });
}
