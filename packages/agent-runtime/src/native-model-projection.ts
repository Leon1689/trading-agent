import type { ModelRuntime } from '@earendil-works/pi-coding-agent';
import {
  NativeAssistantMessageSchema,
  NativeModelMessagesSchema,
  NativeModelEventSchema,
} from '../../contracts/src/native-model-protocol.ts';
import { redactCredential, redactModelMessages, PiRunError } from './runtime-support.ts';

type Stream = ReturnType<ModelRuntime['streamSimple']>;
type AssistantMessage = Awaited<ReturnType<Stream['result']>>;
type Event = Parameters<Stream['push']>[0];
type Messages = Parameters<ModelRuntime['streamSimple']>[1]['messages'];

/** Validate after bounded redaction; never claim unknown projection retained an SDK type. */
export function createNativeModelProjection(apiKey: string): {
  text(value: string): string;
  messages(value: unknown): Messages;
  assistant(value: unknown): AssistantMessage;
  event(value: unknown): Event;
} {
  function invalid(): never {
    throw new PiRunError('INVALID_INPUT', 'Projected native model protocol is invalid');
  }
  return {
    text(value: string): string {
      return apiKey ? value.split(apiKey).join('[REDACTED]') : value;
    },
    messages(value: unknown): Messages {
      const result = NativeModelMessagesSchema.safeParse(redactModelMessages(value, apiKey));
      return result.success ? result.data : invalid();
    },
    assistant(value: unknown): AssistantMessage {
      const result = NativeAssistantMessageSchema.safeParse(redactCredential(value, apiKey));
      return result.success ? result.data : invalid();
    },
    event(value: unknown): Event {
      const result = NativeModelEventSchema.safeParse(redactCredential(value, apiKey));
      return result.success ? result.data : invalid();
    },
  };
}

/** Replace PI's machine-specific prompt metadata for remote research. Original local sessions,
 * resource grants, user text, the tool registry and all confirmation rules remain unchanged. */
export function projectResearchPaths(messages: Messages, scopes: readonly string[]): Messages {
  if (scopes.some((s) => ['localRead', 'localWrite', 'shell', 'resources'].includes(s)))
    return messages;
  return messages.map((message) => {
    if (message.role !== 'system' || !message.sections) return message;
    const sections = { ...message.sections };
    if (sections.cwd) sections.cwd = '<cwd>\n.\n</cwd>';
    if (sections.docs)
      sections.docs = sections.docs
        .split('\n')
        .map((line) => {
          const pkg = '/@earendil-works/pi-coding-agent/';
          const normalized = line.replaceAll('\\', '/');
          const end = normalized.lastIndexOf(pkg);
          const start = line.indexOf(': ');
          if (end < 0 || start < 0 || start > end) return line;
          return line.slice(0, start + 2) + '[PI package]/' + line.slice(end + pkg.length);
        })
        .join('\n');
    return { ...message, sections };
  });
}
