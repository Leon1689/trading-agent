/** Path, catalog and schema-file composition for the typed original-SDK host. */
import { mkdirSync } from 'node:fs';
import { webResourceGuard } from '../permissions/src/native-file-policy.ts';
import { isAbsolute, resolve } from 'node:path';
import { builtinModels } from '@earendil-works/pi-ai/providers/all';
import { createNativeSessionFiles } from '../permissions/src/native-session-files.ts';
import { createNativeSessionRunner } from '../agent-runtime/src/native-session-runtime.ts';
import { PiRunError, resolveNativeRunnerConfig } from '../agent-runtime/src/runtime-support.ts';
import {
  resolvePiNative,
  piSettings,
  textResources,
  nativeCapabilities,
} from './pi-native-config.js';
import { computerPolicy, createComputerTools } from './computer-tools.js';
export { PiRunError, PI_FRAMEWORK } from '../agent-runtime/src/runtime-support.ts';
export { TRADING_SYSTEM_POLICY } from '../agent-runtime/src/native-session-runtime.ts';

export function createPiSessionRunner(config, options) {
  return createNativeSessionRunner(createPiSessionHost(config, options));
}

/** Shared SDK assembly for the deployment runner and isolated validation scripts. */
export function createPiSessionHost(
  config,
  { sessionDir, env = process.env, cwd, computer, streamSimple, onSession } = {},
) {
  const settings = resolveNativeRunnerConfig(config);
  const native = resolvePiNative(config.native);
  if (typeof sessionDir !== 'string' || !isAbsolute(sessionDir))
    throw new PiRunError('CONFIG_ERROR', 'An explicit absolute Pi sessionDir is required');
  const directory = resolve(sessionDir);
  const workingDirectory = resolve(cwd ?? directory);
  const selectedModel = settings.enabled
    ? builtinModels().getModel(settings.provider, settings.model)
    : undefined;
  const localPolicy =
    computer ??
    computerPolicy(
      {},
      {
        workspace: directory + '-workspace',
        protectedPaths: [directory],
      },
    );
  const check = computer
    ? webResourceGuard(native, directory, workingDirectory, computer.protectedPaths)
    : undefined;
  const resourceDir = check?.() ?? native.agentDir ?? directory + '-resources';
  mkdirSync(resourceDir, { recursive: true, mode: 0o700 });
  return {
    settings,
    native,
    directory,
    workingDirectory,
    resourceDir,
    env,
    selectedModel,
    localPolicy,
    sessionFiles: createNativeSessionFiles(directory),
    configuration: {
      resolvePiNative,
      piSettings: (...args) => {
        check?.();
        return piSettings(...args);
      },
      textResources: (...args) => {
        check?.();
        return textResources(...args);
      },
      nativeCapabilities,
    },
    computerTools: (options) => createComputerTools(localPolicy, options),
    importLegacyMessage: (manager, message) => manager.appendMessage(message),
    streamSimple,
    onSession,
  };
}
