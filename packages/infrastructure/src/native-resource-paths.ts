import { existsSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import type { NativeResourcePaths } from '../../application/src/native-resources.ts';

export const nativeResourcePaths: NativeResourcePaths = Object.freeze({
  exists: existsSync,
  realpath: realpathSync,
  isAbsolute,
  relative,
  resolve: (path: string) => resolve(path),
});
