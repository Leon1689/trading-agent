/** Compatibility entry; the main application uses the official AgentSession runner. */
import { builtinModels } from '@earendil-works/pi-ai/providers/all';
import { createCompatibilityRunner } from '../agent-runtime/src/compatibility-runner.ts';
import { resolveCompatibilityRunnerConfig } from '../agent-runtime/src/runtime-support.ts';
export { PiRunError } from '../agent-runtime/src/runtime-support.ts';

export function createPiRunner(config, { env = process.env, models, AgentClass } = {}) {
  const settings = resolveCompatibilityRunnerConfig(config);
  const catalog = settings.enabled ? (models ?? builtinModels()) : undefined;
  return createCompatibilityRunner({
    settings,
    env,
    selectedModel: settings.enabled
      ? catalog.getModel(settings.provider, settings.model)
      : undefined,
    transport: (...args) => catalog.streamSimple(...args),
    AgentClass,
  });
}
