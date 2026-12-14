import { z } from 'zod';
import { DeploymentConfigurationSchema } from './deployment-config.ts';
import { parseProviderJson } from './read-transport.ts';

/** Validate merge operands before spreading them; final deployment fields are checked separately. */
const configurationLayer = z
  .object({
    pi: z.record(z.string(), z.unknown()).optional(),
    execution: z.record(z.string(), z.unknown()).optional(),
  })
  .catchall(z.unknown());
const rootKeys = DeploymentConfigurationSchema.keyof();
const piKeys = DeploymentConfigurationSchema.shape.pi.unwrap().keyof();
const executionKeys = DeploymentConfigurationSchema.shape.execution.unwrap().keyof();

function knownObjectKeys(
  value: unknown,
  keys: z.ZodType<string>,
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => keys.safeParse(key).success)
  );
}

export function parseApplicationConfigurationLayer(value: unknown): z.ZodSafeParseResult<{
  [x: string]: unknown;
  pi?: Record<string, unknown> | undefined;
  execution?: Record<string, unknown> | undefined;
}> {
  // Check original keys before JSON projection can drop reserved names such as __proto__.
  if (
    !knownObjectKeys(value, rootKeys) ||
    (value.pi !== undefined && !knownObjectKeys(value.pi, piKeys)) ||
    (value.execution !== undefined && !knownObjectKeys(value.execution, executionKeys))
  )
    return configurationLayer.safeParse(null);
  return configurationLayer.safeParse(parseProviderJson(value));
}
