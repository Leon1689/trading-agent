import { resolveDeploymentConfig } from '../application/src/deployment-config.ts';
import { resolvePiNative } from './pi-native-config.js';

/** Legacy host bridge: official native settings retain their upstream schema validation. */
export function resolveConfig(input = {}) {
  return resolveDeploymentConfig(input, resolvePiNative);
}
