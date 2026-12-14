/** Schema-file I/O bridge. The pinned upstream schema remains authoritative. */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Value } from 'typebox/value';
import { createNativeConfigurationRuntime } from '../agent-runtime/src/native-config.ts';
import { nativeResourcePaths } from '../infrastructure/src/native-resource-paths.ts';
export { NATIVE_CAPABILITIES } from '../agent-runtime/src/native-config.ts';

export const PI_PACKAGE_ROOT = dirname(
  dirname(fileURLToPath(import.meta.resolve('@earendil-works/pi-coding-agent'))),
);
export const PI_SETTINGS_SCHEMA = JSON.parse(
  readFileSync(join(PI_PACKAGE_ROOT, 'schemas/settings.schema.json'), 'utf8'),
);
export const { resolvePiNative, piSettings, textResources, nativeCapabilities } =
  createNativeConfigurationRuntime({
    schema: PI_SETTINGS_SCHEMA,
    checkOfficialSettings: (value) => Value.Check(PI_SETTINGS_SCHEMA, value),
    paths: nativeResourcePaths,
  });
