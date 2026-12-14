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
