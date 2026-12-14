/** Compatibility host: defaults and absolute runtime paths only. */
import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { resolveComputerPolicy, createSandboxProfile } from '../permissions/src/computer-policy.ts';
import { createNativeComputerTools } from '../agent-runtime/src/computer-tools.ts';
export { COMPUTER_SCOPES } from '../contracts/src/computer-policy.ts';
export { checkWorkspacePath, computerCapabilities } from '../permissions/src/computer-policy.ts';
function runtimePaths() {
  return {
    supportFiles: [
      fileURLToPath(new URL('../agent-runtime/src/computer-worker.ts', import.meta.url)),
      fileURLToPath(new URL('../permissions/src/computer-worker-io.ts', import.meta.url)),
      fileURLToPath(new URL('../contracts/src/computer-execution.ts', import.meta.url)),
      fileURLToPath(new URL('../contracts/src/native-config.ts', import.meta.url)),
      fileURLToPath(new URL('../contracts/src/bounded-json.ts', import.meta.url)),
    ],
    worker: fileURLToPath(new URL('./computer-worker.js', import.meta.url)),
    moduleRoot: realpathSync(
      dirname(
        dirname(
          dirname(dirname(fileURLToPath(import.meta.resolve('@earendil-works/pi-coding-agent')))),
        ),
      ),
    ),
    execPath: realpathSync(process.execPath),
  };
}
export function computerPolicy(input = {}, { workspace, protectedPaths = [], sourceRoot } = {}) {
  return resolveComputerPolicy(input, {
    workspace,
    protectedPaths,
    sourceRoot,
    defaultToolBinDir: join(homedir(), '.pi/agent/bin'),
  });
}
export function sandboxProfile(policy, writable, temp) {
  return createSandboxProfile(policy, writable, temp, runtimePaths());
}
export function createComputerTools(policy, options = {}) {
  return createNativeComputerTools(policy, options, runtimePaths());
}
