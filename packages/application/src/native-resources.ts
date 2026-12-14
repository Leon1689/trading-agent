import { NativeConfigurationSchema } from '../../contracts/src/native-config.ts';
import type { NativeConfiguration } from '../../contracts/src/native-config.ts';
import { parseProviderJson } from '../../contracts/src/read-transport.ts';

export interface NativeResourcePaths {
  isAbsolute(path: string): boolean;
  exists(path: string): boolean;
  realpath(path: string): string;
  resolve(path: string): string;
  relative(base: string, path: string): string;
}
export function nativeConfigurationError(message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code: 'PI_NATIVE_CONFIG_ERROR' });
}
export function resolveNativeConfiguration(
  value: unknown,
  paths: Pick<NativeResourcePaths, 'isAbsolute'>,
  validSettings: (settings: unknown) => boolean,
): NativeConfiguration {
  const input = parseProviderJson(value);
  const parsed = NativeConfigurationSchema.safeParse(input);
  if (!parsed.success)
    throw nativeConfigurationError('Native configuration fields or values are invalid.');
  const native = parsed.data;
  const configuredPaths = [
    native.agentDir,
    ...native.resources.skillPaths,
    ...native.resources.promptPaths,
    ...native.resources.themePaths,
    ...native.resources.extensionPaths,
    ...native.permissions.readPaths,
    ...native.permissions.writePaths,
  ];
  if (configuredPaths.some((path) => path !== null && !paths.isAbsolute(path)))
    throw nativeConfigurationError('Native resource and permission paths must be absolute.');
  if (!validSettings(native.settings))
    throw nativeConfigurationError('Invalid upstream Pi settings.');
  return native;
}
/** Path authority is injected; this policy neither reads files nor executes SDK extensions. */
export function nativeTextResourcePolicy(
  native: NativeConfiguration,
  directories: { cwd: string; agentDir: string },
  paths: NativeResourcePaths,
): { allowed(path: string): boolean } {
  const roots = [directories.cwd, directories.agentDir, ...native.permissions.readPaths].map(
    (path) => paths.realpath(path),
  );
  const allowed = (candidate: string): boolean => {
    const path = paths.exists(candidate) ? paths.realpath(candidate) : paths.resolve(candidate);
    return roots.some((root) => {
      const remainder = paths.relative(root, path);
      return (
        !remainder ||
        (!remainder.startsWith('../') &&
          !remainder.startsWith('..\\') &&
          remainder !== '..' &&
          !paths.isAbsolute(remainder))
      );
    });
  };
  for (const path of [
    ...native.resources.skillPaths,
    ...native.resources.promptPaths,
    ...native.resources.themePaths,
  ])
    if (!allowed(path))
      throw nativeConfigurationError('Resource path requires an independent readPaths grant.');
  return { allowed };
}
