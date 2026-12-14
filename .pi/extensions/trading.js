/** Optional original-SDK entry; typed adapters own configuration, registration and cleanup. */
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { registerTradingExtension } from '../../packages/agent-runtime/src/native-extension.ts';
import { prepareNativeExtension } from '../../packages/permissions/src/native-extension-config.ts';
import { computerPolicy, createComputerTools } from '../../packages/trading/computer-tools.js';
import { TradingService } from '../../packages/trading/service.js';
import { resolveConfig } from '../../packages/trading/config.js';
import { createTaskRuntime } from '../../packages/trading/task-composition.js';

export default function trading(pi) {
  return registerTradingExtension(pi, {
    prepare: () =>
      process.env.PI_TRADING_CONFIG === undefined
        ? null
        : prepareNativeExtension(process.env.PI_TRADING_CONFIG, {
            resolveConfig,
            computerPolicy,
            sourceRoot: resolve(dirname(fileURLToPath(import.meta.url)), '../..'),
          }),
    defaultComputer: {
      workspace: process.cwd(),
      toolBinDir: join(homedir(), '.pi/agent/bin'),
      files: { read: true, write: true },
      shell: { enabled: true, write: true, timeoutMs: 30000 },
      protectedPaths: [],
    },
    createService: (input) => new TradingService(input),
    calculationTools: () => createTaskRuntime({}).modelTools({ allowedScopes: ['compute'] }),
    computerTools: (policy, scopes) => createComputerTools(policy, { scopes }),
  });
}
