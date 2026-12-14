/** Path/configuration adapter for the typed official native entry. */
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PI_PACKAGE_ROOT, resolvePiNative } from './pi-native-config.js';
import { createComputerTools } from './computer-tools.js';
import { TRADING_SYSTEM_POLICY } from './pi-session-runtime.js';
import {
  createNativeLaunchPlanner,
  nativeEnvironment,
} from '../permissions/src/native-launch-plan.ts';
import { runNativeTrading } from '../agent-runtime/src/native-launch.ts';
const bridge = fileURLToPath(new URL('./pi-native-bridge.js', import.meta.url));
const planNative = createNativeLaunchPlanner({
  bridge,
  bridgeSupportFiles: [
    '../agent-runtime/src/native-child-bridge.ts',
    '../contracts/src/native-ipc.ts',
    '../contracts/src/bounded-json.ts',
    '../contracts/src/computer-execution.ts',
    '../contracts/src/native-config.ts',
    '../contracts/src/native-tool-result.ts',
  ].map((path) => fileURLToPath(new URL(path, import.meta.url))),
  packageRoot: PI_PACKAGE_ROOT,
  sourceRoot: resolve(dirname(bridge), '../..'),
  resolveNative: resolvePiNative,
});
export function prepareNativeLaunch(options) {
  const env = nativeEnvironment(
    options.env ?? process.env,
    options.config?.pi?.apiKeyEnv,
    options.config?.providers,
  );
  return planNative({ ...options, env });
}
export function launchNative({
  runtime,
  args = [],
  scopes = ['compute', 'market', 'predict'],
  stdio = 'inherit',
  env = process.env,
  onChild,
} = {}) {
  const traceId = randomUUID();
  return runNativeTrading({
    prepare: (proxy) =>
      prepareNativeLaunch({
        home: runtime.home,
        computer: runtime.computer,
        config: runtime.config,
        args,
        scopes,
        env,
        proxy,
      }),
    tools: (signal) => [
      ...createComputerTools(runtime.computer, {
        scopes,
        names: ['read', 'bash', 'edit', 'write', 'grep', 'find', 'ls', 'powershell'],
        signal,
      }),
      ...runtime.service.modelTools(scopes, signal, undefined, { traceId }),
    ],
    configuration: {
      scopes,
      policy: TRADING_SYSTEM_POLICY,
      maxToolCalls: runtime.config.pi.maxToolCalls,
      modelAuth: runtime.config.pi.apiKeyEnv
        ? { provider: runtime.config.pi.provider, apiKeyEnv: runtime.config.pi.apiKeyEnv }
        : null,
    },
    stdio,
    onChild,
  });
}
