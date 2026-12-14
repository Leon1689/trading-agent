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
import {
  ComputerWorkerRequestSchema,
  ComputerWorkerReplySchema,
} from '../../contracts/src/computer-execution.ts';
import {
  readComputerWorkerInput,
  validateComputerWorkerPath,
  executeComputerWorkerBash,
} from '../../permissions/src/computer-worker-io.ts';

/** The schema and parameter type are paired on the same official SDK tool. Never coerce or strip arguments. */
function bindTool<P>(tool: {
  parameters: object;
  execute: (id: string, args: P, signal?: AbortSignal) => Promise<unknown>;
}) {
  const officialSchema = z.fromJSONSchema(z.record(z.string(), z.json()).parse(tool.parameters));
  const argumentsSchema = z.custom<P>(
    (input) => officialSchema.safeParse(input).success,
    'Invalid official tool arguments',
  );
  return (id: string, args: unknown, signal: AbortSignal) =>
    tool.execute(id, argumentsSchema.parse(args), signal);
}
/** Invoked only by the one-request entry inside the parent's kernel sandbox. */
export async function runComputerWorker(
  input: AsyncIterable<Uint8Array>,
  write: (output: string) => unknown,
): Promise<void> {
  let reply;
  try {
    const { name, id, args, workspace } = ComputerWorkerRequestSchema.parse(
      await readComputerWorkerInput(input),
    );
    validateComputerWorkerPath(
      workspace,
      ['bash', 'powershell'].includes(name) ? undefined : (args.path ?? '.'),
    );
    const factories = {
      read: () => bindTool(createReadTool(workspace)),
      bash: () =>
        bindTool(
          createBashTool(workspace, {
            exposeSessionEnvironment: false,
            operations: { exec: executeComputerWorkerBash },
          }),
        ),
      edit: () => bindTool(createEditTool(workspace)),
      write: () => bindTool(createWriteTool(workspace)),
      grep: () => bindTool(createGrepTool(workspace)),
      find: () => bindTool(createFindTool(workspace)),
      ls: () => bindTool(createLsTool(workspace)),
      powershell: () => bindTool(createPowerShellTool(workspace)),
    };
    const result = await factories[name]()(id, args, new AbortController().signal);
    reply = ComputerWorkerReplySchema.parse({ result });
  } catch (error) {
    reply = {
      error: {
        code: 'COMPUTER_TOOL_FAILED',
        message: (error instanceof Error ? error.message : String(error)).slice(0, 2000),
      },
    };
  }
  write(JSON.stringify(reply));
}
