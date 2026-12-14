import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
  renameSync,
  unlinkSync,
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { NativeConfiguration } from '../../contracts/src/native-config.ts';
import { basename, dirname, join, relative, resolve, isAbsolute } from 'node:path';
import { NativeStoredSettingsSchema } from '../../contracts/src/native-launch.ts';

function denied(): never {
  throw Object.assign(
    new Error(
      'Native paths must be distinct from protected data and settings must be private regular files.',
    ),
    { code: 'NATIVE_PATH_DENIED' },
  );
}
function contains(base: string, path: string): boolean {
  const rest = relative(base, path);
  return !rest || (!rest.startsWith('../') && rest !== '..' && !isAbsolute(rest));
}
export function canonicalPath(path: string): string {
  let cursor = resolve(path);
  const missing: string[] = [];
  while (!existsSync(cursor)) {
    const parent = dirname(cursor);
    if (parent === cursor) denied();
    missing.unshift(basename(cursor));
    cursor = parent;
  }
  return join(realpathSync(cursor), ...missing);
}
export function distinctPath(
  path: string,
  protectedPaths: readonly string[],
  create = false,
): string {
  const real = create ? canonicalPath(path) : realpathSync(path);
  if (protectedPaths.some((root) => contains(real, root) || contains(root, real))) denied();
  return real;
}
export function readNativeSettings(path: string): Record<string, unknown> {
  const before = lstatSync(path, { throwIfNoEntry: false });
  if (!before) return {};
  if (!before.isFile() || before.nlink !== 1) denied();
  const fd = openSync(path, constants.O_NOFOLLOW | constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const check = fstatSync(fd);
    if (
      !check.isFile() ||
      check.nlink !== 1 ||
      before.ino !== check.ino ||
      before.dev !== check.dev
    )
      denied();
    return NativeStoredSettingsSchema.parse(JSON.parse(readFileSync(fd, 'utf8')));
  } finally {
    closeSync(fd);
  }
}
export function saveNativeSettings(path: string, value: Record<string, unknown>): void {
  const temp = join(dirname(path), '.settings-' + randomUUID() + '.tmp');
  const fd = openSync(
    temp,
    constants.O_NOFOLLOW | constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
    0o600,
  );
  try {
    try {
      writeFileSync(fd, JSON.stringify(value, null, 2) + '\n');
    } finally {
      closeSync(fd);
    }
    const check = lstatSync(path, { throwIfNoEntry: false });
    if (check && (!check.isFile() || check.nlink !== 1)) denied();
    renameSync(temp, path);
  } catch (error) {
    try {
      unlinkSync(temp);
    } catch {
      /* The private temporary file may already be gone. */
    }
    throw error;
  }
}

// Text resources in the web SDK are read in the trusted service. Explicit paths
// must stay outside the application, independently of native CLI sandboxing.
export function webResourceGuard(
  native: NativeConfiguration,
  sessionDir: string,
  cwd: string,
  protectedPaths: readonly string[],
): () => string {
  const roots = protectedPaths.map(canonicalPath);
  const resourceDir = native.agentDir ?? sessionDir + '-resources';
  const expected = canonicalPath(resourceDir);
  return () => {
    if (native.agentDir) distinctPath(native.agentDir, [...roots, canonicalPath(cwd)], true);
    if (
      canonicalPath(resourceDir) !== expected ||
      lstatSync(resourceDir, { throwIfNoEntry: false })?.isSymbolicLink()
    )
      denied();
    for (const path of native.permissions.readPaths) distinctPath(path, roots, true);
    if (native.settingsSource === 'files') {
      for (const [root, name] of [
        [cwd, '.pi/settings.json'],
        [resourceDir, 'settings.json'],
      ] as const) {
        const path = join(root, name);
        const metadata = lstatSync(path, { throwIfNoEntry: false });
        if (
          metadata &&
          (!metadata.isFile() ||
            metadata.nlink !== 1 ||
            !contains(canonicalPath(root), realpathSync(path)))
        )
          denied();
      }
    }
    return resourceDir;
  };
}

export function scopedResourcePath(
  path: string,
  protectedPaths: readonly string[],
  workspace: string,
  canRead: boolean,
): string {
  const resource = distinctPath(path, protectedPaths);
  if (!canRead && contains(resource, workspace)) denied();
  return resource;
}
