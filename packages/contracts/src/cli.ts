import { z } from 'zod';
import { StandaloneHomeSchema } from './standalone-runtime.ts';
import { NativeTurnScopeSchema } from './native-turn.ts';
import { ComputerToolNameSchema } from './computer-execution.ts';

export const CliNativeToolsSchema = z.array(ComputerToolNameSchema);
export const CliConversationReplySchema = z.object({
  id: z.string().min(1),
  messages: z.array(z.object({ content: z.string() })),
});

const common = { home: StandaloneHomeSchema };
const scopes = z.array(NativeTurnScopeSchema);
export const CliCommandSchema = z.discriminatedUnion('command', [
  z.strictObject({
    ...common,
    command: z.literal('serve'),
    port: z.number().int().min(0).max(65535),
    localPaper: z.boolean(),
    legacy: z.boolean(),
  }),
  z.strictObject({ ...common, command: z.literal('native'), args: z.array(z.string()), scopes }),
  z.strictObject({ ...common, command: z.literal('init') }),
  z.strictObject({ ...common, command: z.literal('migrate'), sourceHome: StandaloneHomeSchema }),
  z.strictObject({
    ...common,
    command: z.literal('run'),
    prompt: z.string().trim().min(1),
    chat: z.string().min(1).optional(),
    scopes: scopes.optional(),
    localPaper: z.boolean(),
  }),
  z.strictObject({ ...common, command: z.literal('doctor'), localPaper: z.boolean() }),
  z.strictObject({ ...common, command: z.literal('tools'), scopes, localPaper: z.boolean() }),
]);
export type CliCommand = z.infer<typeof CliCommandSchema>;
const argumentsSchema = z.strictObject({
  argv: z.array(z.string()),
  homeEnv: z.string().optional(),
});

/** No I/O: native arguments after -- stay verbatim, and host options never become tool grants. */
export function parseCliArguments(input: unknown): CliCommand {
  const { argv, homeEnv } = argumentsSchema.parse(input);
  const args = [...argv];
  const command = args.shift() ?? 'serve';
  let nativeArgs: string[] = [];
  if (command === 'native') {
    const split = args.indexOf('--');
    if (split >= 0) nativeArgs = args.splice(split).slice(1);
  }
  const options: Record<string, string | true> = {};
  const positionals: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const key = args[index];
    if (key === undefined) break;
    if (key === '--paper' || key === '--no-open') options[key] = true;
    else if (['--home', '--port', '--scopes', '--chat', '--from-harness'].includes(key)) {
      const value = args[++index];
      if (!value || value.startsWith('--')) throw Error('CLI_OPTION_VALUE_REQUIRED');
      options[key] = value;
    } else if (key.startsWith('--')) throw Error('CLI_OPTION_UNKNOWN');
    else positionals.push(key);
  }
  const value = (key: string): string | undefined =>
    typeof options[key] === 'string' ? options[key] : undefined;
  const home = value('--home') ?? homeEnv ?? '.pi-trader';
  const localPaper = options['--paper'] === true;
  const grants = value('--scopes')?.split(',').filter(Boolean);
  switch (command) {
    case 'serve':
    case 'serve-legacy':
      return CliCommandSchema.parse({
        command: 'serve',
        home,
        port: Number(value('--port') ?? 3100),
        localPaper,
        legacy: command === 'serve-legacy',
      });
    case 'native':
      return CliCommandSchema.parse({
        command,
        home,
        args: nativeArgs,
        scopes: grants ?? ['compute', 'market', 'predict', 'resources'],
      });
    case 'init':
      return CliCommandSchema.parse({ command, home });
    case 'migrate':
      if (!value('--from-harness')) throw Error('SOURCE_REQUIRED');
      return CliCommandSchema.parse({ command, home, sourceHome: value('--from-harness') });
    case 'doctor':
      return CliCommandSchema.parse({ command, home, localPaper });
    case 'tools':
      return CliCommandSchema.parse({
        command,
        home,
        localPaper,
        scopes: grants ?? ['compute', 'market', 'predict'],
      });
    case 'run':
      if (!positionals.join(' ').trim()) throw Error('PROMPT_REQUIRED');
      return CliCommandSchema.parse({
        command,
        home,
        localPaper,
        prompt: positionals.join(' ').trim(),
        chat: value('--chat'),
        scopes: grants,
      });
    default:
      throw Error('COMMAND_UNKNOWN');
  }
}
