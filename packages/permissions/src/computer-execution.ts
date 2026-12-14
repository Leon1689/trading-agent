import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { ComputerPolicySchema, SandboxRuntimeSchema } from '../../contracts/src/computer-policy.ts';
import type { SandboxRuntime } from '../../contracts/src/computer-policy.ts';
import {
  ComputerExecutionOptionsSchema,
  ComputerToolNameSchema,
  ComputerWorkerReplySchema,
  COMPUTER_TOOL_GRANTS,
  parseComputerArguments,
} from '../../contracts/src/computer-execution.ts';
import type {
  ComputerExecutor,
  ComputerExecutionOptions,
  ComputerToolResult,
  ComputerToolName,
} from '../../contracts/src/computer-execution.ts';
import { parseProviderJson } from '../../contracts/src/read-transport.ts';
import { checkWorkspacePath, createSandboxProfile } from './computer-policy.ts';

const MAX_BYTES = 4 * 1024 * 1024;
function failure(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}
/** Fixed local worker transport. It owns no broker, approval, database or HTTP capability. */
export function createComputerExecutor(
  policyInput: unknown,
  optionsInput: ComputerExecutionOptions,
  runtimeInput: SandboxRuntime,
  validateArguments: (name: ComputerToolName, input: unknown) => void,
): ComputerExecutor {
  const policy = ComputerPolicySchema.parse(policyInput);
  const options = ComputerExecutionOptionsSchema.parse(optionsInput);
  const runtime = SandboxRuntimeSchema.parse(runtimeInput);
  return {
    execute: async (nameInput, id, input, signal) => {
      const name = ComputerToolNameSchema.parse(nameInput);
      const grant = COMPUTER_TOOL_GRANTS[name];
      if (!options.names.includes(name) || !options.scopes.includes(grant))
        throw failure('COMPUTER_SCOPE_REQUIRED', `This tool requires ${grant}`);
      if (name === 'edit' && !options.scopes.includes('localRead'))
        throw failure('COMPUTER_SCOPE_REQUIRED', 'edit also requires localRead');
      const shell = name === 'bash' || name === 'powershell';
      const fileWrite = name === 'write' || name === 'edit';
      if (
        (!shell && !fileWrite && !policy.files.read) ||
        (fileWrite && !policy.files.write) ||
        (name === 'edit' && !policy.files.read) ||
        (shell && !policy.shell.enabled)
      )
        throw failure('COMPUTER_PERMISSION_DENIED', 'Tool disabled by independent computer policy');
      if (process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec'))
        throw failure(
          'SANDBOX_UNAVAILABLE',
          'This installation requires macOS sandbox-exec; no unsandboxed fallback',
        );
      const combined = options.signal
        ? AbortSignal.any([signal ?? new AbortController().signal, options.signal])
        : signal;
      combined?.throwIfAborted();
      let args: ReturnType<typeof parseComputerArguments>;
      let payload: string;
      try {
        z.string().min(1).max(4096).parse(id);
        args = parseComputerArguments(input);
        validateArguments(name, args);
        payload = JSON.stringify({ name, id, args, workspace: policy.workspace });
        if (Buffer.byteLength(payload) > MAX_BYTES) throw Error('Input too large');
      } catch {
        throw failure('INVALID_COMPUTER_INPUT', 'Computer tool input is invalid or too large');
      }
      if (!shell) checkWorkspacePath(policy.workspace, args.path ?? '.');
      const temp = join(policy.workspace, '.pi-tool-tmp');
      checkWorkspacePath(policy.workspace, temp, { directory: true });
      const writable = shell ? policy.shell.write : fileWrite;
      const profile = createSandboxProfile(policy, writable, temp, runtime);
      mkdirSync(temp, { recursive: true, mode: 0o700 });
      const timeout = Math.min(
        policy.shell.timeoutMs,
        typeof args.timeout === 'number' && args.timeout > 0
          ? args.timeout * 1000
          : policy.shell.timeoutMs,
      );
      return await new Promise<ComputerToolResult>((resolveResult, reject) => {
        const child = spawn(
          '/usr/bin/sandbox-exec',
          ['-p', profile, runtime.execPath, runtime.worker],
          {
            cwd: policy.workspace,
            env: {
              PATH: '/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin',
              HOME: policy.workspace,
              TMPDIR: temp,
              LANG: 'en_US.UTF-8',
              OPENSSL_CONF: '/dev/null',
              PI_CODING_AGENT_DIR: dirname(policy.toolBinDir),
              PI_OFFLINE: '1',
            },
            stdio: ['pipe', 'pipe', 'pipe'],
            detached: true,
          },
        );
        const output: Buffer[] = [];
        let bytes = 0;
        let diagnostic = '';
        let failed: Error | undefined;
        let closed = false;
        const kill = (): void => {
          try {
            if (child.pid === undefined) child.kill('SIGKILL');
            else process.kill(-child.pid, 'SIGKILL');
          } catch {
            child.kill('SIGKILL');
          }
        };
        const stop = (error: Error): void => {
          failed ??= error;
          kill();
        };
        const abort = (): void => stop(failure('CANCELLED', 'Computer tool cancelled'));
        const timer = setTimeout(
          () => stop(failure('TIMEOUT', 'Computer tool timed out')),
          timeout,
        );
        combined?.addEventListener('abort', abort, { once: true });
        if (combined?.aborted) abort();
        child.stdout.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > MAX_BYTES) stop(failure('OUTPUT_LIMIT', 'Tool output too large'));
          else output.push(chunk);
        });
        child.stderr.on('data', (chunk: Buffer) => {
          if (diagnostic.length < 4096) diagnostic = (diagnostic + chunk.toString()).slice(0, 4096);
        });
        child.on('error', (error) => {
          failed ??= error;
        });
        child.on('close', (code) => {
          if (closed) return;
          closed = true;
          clearTimeout(timer);
          combined?.removeEventListener('abort', abort);
          kill();
          if (failed) {
            reject(failed);
            return;
          }
          try {
            const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(output));
            const json = parseProviderJson(JSON.parse(text));
            const reply = ComputerWorkerReplySchema.parse(json);
            if ('error' in reply) reject(failure(reply.error.code, reply.error.message));
            else if (code !== 0)
              reject(failure('SANDBOX_EXECUTION_FAILED', 'Isolated Pi tool exited unsuccessfully'));
            else resolveResult(reply.result);
          } catch {
            reject(
              Object.assign(
                failure(
                  'SANDBOX_EXECUTION_FAILED',
                  `Isolated Pi tool failed (${code}); sandbox execution did not produce a result`,
                ),
                { diagnostic },
              ),
            );
          }
        });
        child.stdin.on('error', () => {});
        child.stdin.end(payload);
      });
    },
  };
}
