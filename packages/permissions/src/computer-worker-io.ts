import { spawn } from 'node:child_process';
import { lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
const MAX_BYTES = 4 * 1024 * 1024;
/** Read one bounded UTF-8 message. Chunk boundaries must not change Unicode arguments. */
export async function readComputerWorkerInput(input: AsyncIterable<Uint8Array>): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of input) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) throw new Error('Input too large');
    chunks.push(Buffer.from(chunk));
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
}
/** This supplements the parent's kernel sandbox; it is not an authorization mechanism itself. */
export function validateComputerWorkerPath(workspace: string, path?: string): void {
  if (
    !isAbsolute(workspace) ||
    realpathSync(workspace) !== workspace ||
    !lstatSync(workspace).isDirectory()
  )
    throw new Error('Workspace must be a canonical directory');
  if (path === undefined) return;
  const target = resolve(workspace, path);
  const rel = relative(workspace, target);
  if (rel === '..' || rel.startsWith('../') || isAbsolute(rel))
    throw new Error('Path outside workspace');
  let part = workspace;
  for (const segment of rel.split('/').filter(Boolean)) {
    part = resolve(part, segment);
    let stat;
    try {
      stat = lstatSync(part);
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')
        continue;
      throw error;
    }
    if (
      stat.isSymbolicLink() ||
      (!stat.isFile() && !stat.isDirectory()) ||
      (stat.isFile() && stat.nlink !== 1)
    )
      throw new Error('Symlinks, hard links and special files denied');
  }
}
export interface WorkerShellOptions {
  onData: (data: Buffer) => void;
  signal?: AbortSignal;
}
/** Fixed bash flags and the already-sanitized worker environment; the parent owns the process-group deadline. */
export async function executeComputerWorkerBash(
  command: string,
  cwd: string,
  options: WorkerShellOptions,
): Promise<{ exitCode: number | null }> {
  options.signal?.throwIfAborted();
  return new Promise((resolveResult, reject) => {
    const child = spawn('/bin/bash', ['--noprofile', '--norc', '-c', command], {
      cwd,
      env: process.env,
      detached: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const abort = (): void => {
      child.kill('SIGKILL');
    };
    const cleanup = (): void | undefined => options.signal?.removeEventListener('abort', abort);
    child.stdout.on('data', options.onData);
    child.stderr.on('data', options.onData);
    child.on('error', (error) => {
      cleanup();
      reject(error);
    });
    child.on('close', (exitCode) => {
      cleanup();
      resolveResult({ exitCode });
    });
    options.signal?.addEventListener('abort', abort, { once: true });
    if (options.signal?.aborted) abort();
  });
}
