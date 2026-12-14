import { mkdirSync, realpathSync, existsSync, lstatSync } from 'node:fs';
import { basename, dirname, resolve, relative, isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { ComputerConfigurationSchema } from '../../contracts/src/deployment-config.ts';
import {
  ComputerContextSchema,
  ComputerPolicySchema,
  SandboxRuntimeSchema,
  COMPUTER_SCOPES,
} from '../../contracts/src/computer-policy.ts';
import type {
  ComputerContext,
  ComputerPolicy,
  SandboxRuntime,
} from '../../contracts/src/computer-policy.ts';
function fail(code: string, message: string): never {
  throw Object.assign(new Error(message), { code });
}
const within = (root: string, path: string): boolean => {
  const r = relative(root, path);
  return !r || (!r.startsWith('..' + '/') && r !== '..' && !isAbsolute(r));
};
export function resolveComputerPolicy(input: unknown, context: ComputerContext): ComputerPolicy {
  const parsed = ComputerConfigurationSchema.safeParse(input);
  const options = ComputerContextSchema.safeParse(context);
  if (!parsed.success || !options.success)
    fail('INVALID_COMPUTER_CONFIG', 'Computer configuration is invalid');
  const values = parsed.data;
  const settings = options.data;
  let root = resolve(
    values.workspace ??
      settings.workspace ??
      fail('WORKSPACE_REQUIRED', 'Computer workspace is required'),
  );
  const canonical = (path: string): string => {
    let existing = resolve(path);
    const suffix: string[] = [];
    while (!existsSync(existing)) {
      suffix.unshift(basename(existing));
      existing = dirname(existing);
    }
    return join(realpathSync(existing), ...suffix);
  };
  if (existsSync(root) && lstatSync(root).isSymbolicLink())
    fail('WORKSPACE_SYMLINK', 'Workspace itself must not be a symlink');
  root = canonical(root);
  const protectedPaths = settings.protectedPaths.map(canonical);
  for (const path of [
    ...protectedPaths,
    ...(settings.sourceRoot ? [canonical(settings.sourceRoot)] : []),
  ])
    if (within(root, path) || within(path, root))
      fail(
        'PROTECTED_WORKSPACE',
        'Computer workspace must be separate from application data and source',
      );
  mkdirSync(root, { recursive: true, mode: 0o700 });
  return {
    workspace: root,
    toolBinDir: resolve(values.toolBinDir ?? settings.defaultToolBinDir),
    files: { ...values.files },
    shell: { ...values.shell },
    protectedPaths: protectedPaths.map((path) => resolve(path)),
  };
}
export function checkWorkspacePath(
  root: string,
  path: string,
  { directory = false }: { directory?: boolean } = {},
): string {
  const parsed = z
    .tuple([z.string().min(1).max(4096), z.string().max(4096)])
    .safeParse([root, path]);
  if (!parsed.success || root.includes('\0') || path.includes('\0') || !isAbsolute(root))
    fail('PATH_DENIED', 'Workspace path is invalid');
  const absolute = resolve(root, path);
  if (!within(root, absolute)) fail('PATH_DENIED', 'Path is outside the configured workspace');
  let cursor = absolute;
  while (within(root, cursor)) {
    if (
      existsSync(cursor) ||
      (() => {
        try {
          lstatSync(cursor);
          return true;
        } catch {
          return false;
        }
      })()
    ) {
      const stat = lstatSync(cursor);
      if (
        stat.isSymbolicLink() ||
        (!stat.isDirectory() && !stat.isFile()) ||
        (stat.isFile() && stat.nlink !== 1)
      )
        fail('PATH_DENIED', 'Symlinks, hard links and special files are not permitted');
      if (cursor === absolute && directory && !stat.isDirectory())
        fail('PATH_DENIED', 'Expected a directory');
    }
    if (cursor === root) break;
    cursor = dirname(cursor);
  }
  return absolute;
}
export function createSandboxProfile(
  policyInput: unknown,
  writable: boolean,
  temp: string,
  runtimeInput: SandboxRuntime,
): string {
  const policy = ComputerPolicySchema.parse(policyInput);
  const {
    worker,
    moduleRoot,
    execPath,
    supportFiles = [],
  } = SandboxRuntimeSchema.parse(runtimeInput);
  if (typeof writable !== 'boolean')
    fail('INVALID_COMPUTER_CONFIG', 'Sandbox write flag must be explicit');
  for (const path of [
    policy.workspace,
    policy.toolBinDir,
    worker,
    moduleRoot,
    execPath,
    ...policy.protectedPaths,
    ...supportFiles,
  ])
    if (!isAbsolute(path)) fail('INVALID_COMPUTER_CONFIG', 'Sandbox paths must be absolute');
  checkWorkspacePath(policy.workspace, temp, { directory: true });
  const quoted = (path: string): string => JSON.stringify(path);
  const readRoots = [
    '/System',
    '/usr',
    '/bin',
    '/sbin',
    '/Library/Apple',
    '/private/var/db/dyld',
    '/opt/homebrew/Cellar',
    '/opt/homebrew/opt',
    moduleRoot,
    dirname(execPath),
    policy.workspace,
  ];
  return `(version 1)\n(deny default)\n(allow process-exec)\n(allow process-fork)\n(allow sysctl-read)\n(allow file-read-metadata)\n(allow file-read* (literal "/"))\n(allow file-read* ${readRoots.map((p) => `(subpath ${quoted(p)})`).join(' ')} (literal ${quoted(worker)}) ${supportFiles.map((p) => `(literal ${quoted(p)})`).join(' ')} (literal ${quoted(join(dirname(worker), 'package.json'))}) (literal ${quoted(resolve(dirname(worker), '../../package.json'))}) (literal ${quoted(join(policy.toolBinDir, 'rg'))}) (literal ${quoted(join(policy.toolBinDir, 'fd'))}) (literal "/dev/null") (literal "/dev/urandom") (literal "/dev/random"))\n(allow file-write* (subpath ${quoted(temp)}) ${writable ? `(subpath ${quoted(policy.workspace)})` : ''} (literal "/dev/null"))\n(deny network*)\n${policy.protectedPaths.map((p) => `(deny file-read-data file-write* (subpath ${quoted(p)}))`).join('\n')}`;
}
export function computerCapabilities(policyInput: unknown): ComputerCapabilities {
  const policy = ComputerPolicySchema.parse(policyInput);
  return {
    tools: ['read', 'bash', 'edit', 'write'],
    workspace: policy.workspace,
    files: policy.files,
    shell: { ...policy.shell, network: false, credentialsInherited: false },
    scopes: COMPUTER_SCOPES,
    sandbox: 'macOS sandbox-exec',
    available: process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec'),
  };
}

export type ComputerCapabilities = {
  tools: string[];
  workspace: string;
  files: { read: boolean; write: boolean };
  shell: {
    network: boolean;
    credentialsInherited: boolean;
    enabled: boolean;
    write: boolean;
    timeoutMs: number;
  };
  scopes: readonly ['localRead', 'localWrite', 'shell'];
  sandbox: string;
  available: boolean;
};
