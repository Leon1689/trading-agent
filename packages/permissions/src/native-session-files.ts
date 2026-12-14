import type { Stats } from 'node:fs';
import {
  constants,
  closeSync,
  fchmodSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import {
  NativeChatIdSchema,
  validateNativeSessionText,
} from '../../contracts/src/native-session-file.ts';
import { PiRunError } from '../../contracts/src/pi-runtime-error.ts';
const MAX_BYTES = 64 * 1024 * 1024;
function stat(path: string): Stats | null {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')
      return null;
    throw error;
  }
}
function denied(): never {
  throw new PiRunError(
    'SESSION_PATH_DENIED',
    'Pi session path must be a private regular file in a real directory',
    403,
  );
}
function bounded(size: number): void {
  if (size > MAX_BYTES)
    throw new PiRunError(
      'CONTEXT_LIMIT',
      'Pi session exceeds local storage limit; export and start a new conversation',
      413,
    );
}
/** Application-owned native JSONL only; no SDK, model, broker or business-store dependency. */
export function createNativeSessionFiles(directoryInput: string): NativeSessionFiles {
  if (
    typeof directoryInput !== 'string' ||
    !isAbsolute(directoryInput) ||
    directoryInput.includes('\0')
  )
    throw new PiRunError('CONFIG_ERROR', 'An explicit absolute Pi sessionDir is required');
  const directory = resolve(directoryInput);
  function pathFor(chatId: unknown): string {
    const parsed = NativeChatIdSchema.safeParse(chatId);
    if (!parsed.success)
      throw new PiRunError('INVALID_INPUT', 'chatId must be a safe opaque identifier');
    return join(directory, `${parsed.data}.jsonl`);
  }
  function directoryExists(create: boolean): boolean {
    let info = stat(directory);
    if (!info) {
      if (!create) return false;
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      info = lstatSync(directory);
    }
    if (info.isSymbolicLink() || !info.isDirectory()) denied();
    return true;
  }
  function readPath(path: string, restrictMode: boolean): string {
    const before = lstatSync(path);
    if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1) denied();
    bounded(before.size);
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const current = fstatSync(fd);
      if (
        !current.isFile() ||
        current.nlink !== 1 ||
        current.dev !== before.dev ||
        current.ino !== before.ino
      )
        denied();
      bounded(current.size);
      const chunks: Buffer[] = [];
      let total = 0;
      while (true) {
        const chunk = Buffer.allocUnsafe(65536);
        const size = readSync(fd, chunk);
        if (!size) break;
        total += size;
        bounded(total);
        chunks.push(chunk.subarray(0, size));
      }
      let content: string;
      try {
        content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
          Buffer.concat(chunks),
        );
      } catch {
        throw new PiRunError(
          'SESSION_CORRUPT',
          'Native session contains invalid UTF-8; preserve the original file',
          409,
        );
      }
      validateNativeSessionText(content);
      if (restrictMode) fchmodSync(fd, 0o600);
      return content;
    } finally {
      closeSync(fd);
    }
  }
  function inspect(chatId: unknown, create: boolean): { path: string; content: string } | null {
    const path = pathFor(chatId);
    if (!directoryExists(create)) return null;
    if (!stat(path)) {
      if (!create) return null;
      closeSync(openSync(path, 'wx', 0o600));
    }
    return { path, content: readPath(path, true) };
  }
  function assertNew(chatId: unknown): string {
    const path = pathFor(chatId);
    if (stat(path)) throw new PiRunError('SESSION_EXISTS', 'Target Pi session already exists', 409);
    return path;
  }
  function writeBranch(chatId: unknown, records: readonly unknown[], generated?: string): string {
    const target = assertNew(chatId);
    const content = records.map((record) => JSON.stringify(record)).join('\n') + '\n';
    bounded(Buffer.byteLength(content));
    const id = validateNativeSessionText(content);
    directoryExists(true);
    // Only remove the SDK-created artifact of this same branch, never another session or target.
    const generatedIdentity = generated ? stat(generated) : null;
    if (generated) {
      if (
        !isAbsolute(generated) ||
        dirname(resolve(generated)) !== directory ||
        resolve(generated) === target ||
        !generated.endsWith('.jsonl')
      )
        denied();
      if (stat(generated) && validateNativeSessionText(readPath(generated, false)) !== id) denied();
    }
    const fd = openSync(target, 'wx', 0o600);
    const owned = fstatSync(fd);
    try {
      writeFileSync(fd, content);
    } catch (error) {
      const current = stat(target);
      if (current?.dev === owned.dev && current.ino === owned.ino) unlinkSync(target);
      throw error;
    } finally {
      closeSync(fd);
    }
    if (generated && generatedIdentity) {
      const current = stat(generated);
      if (
        current &&
        (current.dev !== generatedIdentity.dev || current.ino !== generatedIdentity.ino)
      )
        denied();
      if (current) unlinkSync(generated);
    }
    return target;
  }
  return {
    pathFor,
    assertNew,
    writeBranch,
    prepare: (chatId: unknown, create = false) => inspect(chatId, create)?.path ?? null,
    read: (chatId: unknown) => inspect(chatId, false)?.content ?? null,
  };
}

export type NativeSessionFiles = {
  pathFor: (chatId: unknown) => string;
  assertNew: (chatId: unknown) => string;
  writeBranch: (chatId: unknown, records: readonly unknown[], generated?: string) => string;
  prepare: (chatId: unknown, create?: boolean) => string | null;
  read: (chatId: unknown) => string | null;
};
