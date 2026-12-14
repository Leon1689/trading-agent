import { lstatSync, readFileSync, mkdirSync } from 'node:fs';
import { isAbsolute, join, dirname, basename } from 'node:path';
import {
  NativeExtensionFileSchema,
  ExtensionExecutionSchema,
} from '../../contracts/src/native-extension.ts';
import { parseProviderJson } from '../../contracts/src/read-transport.ts';
import type { DeploymentConfiguration } from '../../contracts/src/deployment-config.ts';
import type { ComputerContext, ComputerPolicy } from '../../contracts/src/computer-policy.ts';

export interface NativeExtensionConfigurationBindings {
  resolveConfig(value: unknown): DeploymentConfiguration;
  computerPolicy(
    value: unknown,
    context: Omit<ComputerContext, 'defaultToolBinDir'>,
  ): ComputerPolicy;
  sourceRoot: string;
}
/** Read only the explicit configuration; validation finishes before creating its data directory. */
export function prepareNativeExtension(
  configFile: string,
  bindings: NativeExtensionConfigurationBindings,
): PreparedNativeExtension {
  if (!isAbsolute(configFile) || configFile.includes('\0'))
    throw Error('PI_TRADING_CONFIG must identify an explicit regular configuration file');
  const metadata = lstatSync(configFile);
  if (!metadata.isFile() || metadata.isSymbolicLink() || metadata.size > 4 * 1024 * 1024)
    throw Error('PI_TRADING_CONFIG must identify a regular configuration file of at most 4 MiB');
  const bytes = readFileSync(configFile);
  if (bytes.byteLength > 4 * 1024 * 1024) throw Error('Extension configuration exceeds 4 MiB');
  const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const { dataDir, extension, ...deployment } = NativeExtensionFileSchema.parse(
    parseProviderJson(raw),
  );
  if (!isAbsolute(dataDir) || dataDir.includes('\0'))
    throw Error('Extension config requires an absolute dataDir');
  if (deployment.execution !== undefined) ExtensionExecutionSchema.parse(deployment.execution);
  // Validate complete config first, then disable model recursion and all background work in this optional entry.
  const checked = bindings.resolveConfig(deployment);
  const config = bindings.resolveConfig({
    ...checked,
    execution: { mode: 'READ_ONLY' },
    pi: { ...checked.pi, enabled: false },
    scheduler: { ...checked.scheduler, enabled: false },
  });
  const computer = bindings.computerPolicy(config.computer, {
    workspace: join(dirname(dataDir), basename(dataDir) + '-workspace'),
    protectedPaths: [dataDir],
    sourceRoot: bindings.sourceRoot,
  });
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  return {
    path: join(dataDir, 'extension.sqlite'),
    config,
    computer,
    allowedScopes: extension.allowedScopes,
    computerScopes: extension.allowedComputerScopes,
  };
}

export interface PreparedNativeExtension {
  path: string;
  config: DeploymentConfiguration;
  computer: ComputerPolicy;
  allowedScopes: ReturnType<typeof NativeExtensionFileSchema.parse>['extension']['allowedScopes'];
  computerScopes: ReturnType<
    typeof NativeExtensionFileSchema.parse
  >['extension']['allowedComputerScopes'];
}
