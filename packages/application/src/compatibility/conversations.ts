import type {
  CompatibilityRoutes,
  IdMethod,
  InputMethod,
  SignalMethod,
} from '../../../domain/src/compatibility.ts';
import { inputId } from './input.ts';
export interface ConversationsCompatibilityPorts {
  chats: {
    create: InputMethod;
    list: InputMethod;
    update: InputMethod;
    recover: InputMethod;
    feedback: InputMethod;
    get: IdMethod;
    send: SignalMethod;
    export: IdMethod;
  };
  sessions: {
    search: InputMethod;
    trash: InputMethod;
    restore: InputMethod;
    fork: InputMethod;
    native: InputMethod;
    exportNative: InputMethod;
  };
}
export function conversationsCompatibility(
  p: ConversationsCompatibilityPorts,
): CompatibilityRoutes {
  return Object.freeze({
    'chat.create': (input) => p.chats.create(input),
    'chat.list': (input) => p.chats.list(input),
    'chat.update': (input) => p.chats.update(input),
    'chat.recover': (input) => p.chats.recover(input),
    'chat.feedback': (input) => p.chats.feedback(input),
    'chat.get': (input) => p.chats.get(inputId(input)),
    'chat.send': (input, context) => p.chats.send(input, context.signal),
    'chat.export': (input) => p.chats.export(inputId(input)),
    'chat.search': (input) => p.sessions.search(input),
    'chat.trash': (input) => p.sessions.trash(input),
    'chat.restore': (input) => p.sessions.restore(input),
    'chat.fork': (input) => p.sessions.fork(input),
    'chat.native': (input) => p.sessions.native(input),
    'chat.exportNative': (input) => p.sessions.exportNative(input),
  });
}
