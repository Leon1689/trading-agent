import type { ToolDefinition } from '@earendil-works/pi-coding-agent';
import {
  createReadTool,
  createBashTool,
  createEditTool,
  createWriteTool,
  createGrepTool,
  createFindTool,
  createLsTool,
  createPowerShellTool,
} from '@earendil-works/pi-coding-agent';
import { z } from 'zod';
import { ComputerPolicySchema } from '../../contracts/src/computer-policy.ts';
import type { SandboxRuntime } from '../../contracts/src/computer-policy.ts';
import {
  ComputerExecutionOptionsSchema,
  COMPUTER_TOOL_GRANTS,
} from '../../contracts/src/computer-execution.ts';
import type { ComputerExecutionOptions } from '../../contracts/src/computer-execution.ts';
import { createComputerExecutor } from '../../permissions/src/computer-execution.ts';

/** Reuse all upstream definitions; only execution crosses into the isolated permission layer. */
export function createNativeComputerTools(
  policyInput: unknown,
  optionsInput: ComputerExecutionOptions,
  runtime: SandboxRuntime,
): NativeComputerTool[] {
  const policy = ComputerPolicySchema.parse(policyInput);
  const options = ComputerExecutionOptionsSchema.parse(optionsInput);
  const factories = {
    read: createReadTool,
    bash: createBashTool,
    edit: createEditTool,
    write: createWriteTool,
    grep: createGrepTool,
    find: createFindTool,
    ls: createLsTool,
    powershell: createPowerShellTool,
  };
  const definitions = options.names.map((name) => ({
    name,
    tool: factories[name](policy.workspace),
  }));
  // Compile the exact pinned upstream schema, without replacing it with a reduced argument list.
  const validators = new Map(
    definitions.map(({ name, tool }) => [
      name,
      z.fromJSONSchema(z.record(z.string(), z.json()).parse(tool.parameters)),
    ]),
  );
  const executor = createComputerExecutor(policy, options, runtime, (name, input) => {
    const validator = validators.get(name);
    if (!validator) throw new Error('Unregistered native tool');
    validator.parse(input);
  });
  return definitions.map(({ name, tool }) => {
    return {
      ...tool,
      label: tool.label ?? tool.name,
      executionMode: 'sequential' as const,
      description:
        tool.description +
        `\nWorkspace: ${policy.workspace}. Requires ${COMPUTER_TOOL_GRANTS[name]} permission. Shell has no network or application credentials.`,
      execute: (id: string, args: unknown, signal?: AbortSignal) =>
        executor.execute(name, id, args, signal),
    };
  });
}

export interface NativeComputerTool extends Pick<
  ToolDefinition,
  'name' | 'label' | 'description' | 'parameters'
> {
  executionMode: 'sequential';
  execute(
    id: string,
    args: unknown,
    signal?: AbortSignal,
  ): ReturnType<ReturnType<typeof createComputerExecutor>['execute']>;
}
