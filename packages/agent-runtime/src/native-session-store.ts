import type { NativeSessionMetadata, NativeSessionTree } from './session-history.ts';
import { SessionManager } from '@earendil-works/pi-coding-agent';
import type { createNativeSessionFiles } from '../../permissions/src/native-session-files.ts';
import { NativeChatIdSchema } from '../../contracts/src/native-session-file.ts';
import { PiRunError } from './runtime-support.ts';
import { nativeSessionMetadata, nativeSessionTree } from './session-history.ts';

type SessionFiles = ReturnType<typeof createNativeSessionFiles>;
interface ForkInput {
  sourceChatId: unknown;
  targetChatId: unknown;
  userMessageIndex?: unknown;
  userEntryId?: unknown;
}
function chatId(input: unknown): string {
  const result = NativeChatIdSchema.safeParse(input);
  if (!result.success)
    throw new PiRunError('INVALID_INPUT', 'chatId must be a safe opaque identifier');
  return result.data;
}
function missing(): never {
  throw new PiRunError('SESSION_NOT_FOUND', 'Native Pi session does not exist', 404);
}

/** The SDK owns native branches; the permission adapter owns all file reads and exclusive writes. */
export function createNativeSessionStore(
  directory: string,
  workingDirectory: string,
  files: Pick<SessionFiles, 'prepare' | 'read' | 'assertNew' | 'writeBranch'>,
  busy: Pick<ReadonlySet<string>, 'has'>,
): NativeSessionStore {
  function open(id: unknown, create: true): SessionManager;
  function open(id: unknown, create?: false): SessionManager | null;
  function open(id: unknown, create = false): SessionManager | null {
    const path = files.prepare(chatId(id), create);
    if (path === null) {
      if (create) missing();
      return null;
    }
    return SessionManager.open(path, directory, workingDirectory);
  }
  function describe(id: unknown): NativeSessionDescription | null {
    const manager = open(id);
    return manager
      ? { ...nativeSessionMetadata(manager), entries: nativeSessionTree(manager) }
      : null;
  }
  function exportSession(id: unknown): NativeSessionExport {
    const stableId = chatId(id);
    const manager = open(stableId) ?? missing();
    return {
      ...nativeSessionMetadata(manager),
      filename: `${stableId}.pi.jsonl`,
      mimeType: 'application/x-ndjson',
      content: files.read(stableId) ?? missing(),
    };
  }
  function fork(input: ForkInput): NativeSessionDescription | null {
    const source = chatId(input.sourceChatId);
    const target = chatId(input.targetChatId);
    if (busy.has(source) || busy.has(target))
      throw new PiRunError('CHAT_BUSY', 'Cannot fork a running native session', 409);
    files.assertNew(target);
    const manager = open(source);
    // Never-run UI chats have no native history; do not manufacture it during a fork.
    if (!manager) return null;
    const users = manager
      .getBranch()
      .filter((entry) => entry.type === 'message' && entry.message.role === 'user');
    const selected =
      input.userEntryId !== undefined
        ? users.find((entry) => entry.id === input.userEntryId)
        : typeof input.userMessageIndex === 'number' &&
            Number.isSafeInteger(input.userMessageIndex) &&
            input.userMessageIndex >= 0
          ? users[input.userMessageIndex]
          : undefined;
    if (!selected)
      throw new PiRunError(
        'INVALID_INPUT',
        'userEntryId or userMessageIndex must identify an existing native user turn',
      );
    let generated: string | undefined;
    if (selected.parentId !== null) generated = manager.createBranchedSession(selected.parentId);
    else manager.newSession({ parentSession: manager.getSessionFile() });
    files.writeBranch(target, [manager.getHeader(), ...manager.getEntries()], generated);
    return describe(target);
  }
  return { open, describe, export: exportSession, fork };
}

export interface NativeSessionDescription extends NativeSessionMetadata {
  entries: NativeSessionTree;
}
export interface NativeSessionExport extends NativeSessionMetadata {
  filename: string;
  mimeType: string;
  content: string;
}
export interface NativeSessionStore {
  open(id: unknown, create: true): SessionManager;
  open(id: unknown, create?: false): SessionManager | null;
  describe(id: unknown): NativeSessionDescription | null;
  export(id: unknown): NativeSessionExport;
  fork(input: ForkInput): NativeSessionDescription | null;
}
