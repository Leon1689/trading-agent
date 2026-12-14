import {
  parseCliArguments,
  CliNativeToolsSchema,
  CliConversationReplySchema,
} from '../../../packages/contracts/src/cli.ts';
import { FRAMEWORK } from '../../../packages/contracts/src/standalone-runtime.ts';
import { COMPUTER_TOOL_GRANTS } from '../../../packages/contracts/src/computer-execution.ts';
import {
  resolveCliHome,
  initializeCliHome,
} from '../../../packages/infrastructure/src/cli-files.ts';
import { TradingError } from '../../../packages/domain/src/trading-error.ts';
import type { createStandaloneApplication, StandaloneInput } from './standalone-runtime.ts';

type Runtime = Awaited<
  ReturnType<ReturnType<typeof createStandaloneApplication>['createStandaloneRuntime']>
>;
interface CliServer {
  url: string;
  runtime: Pick<Runtime, 'config' | 'service'>;
  close(): Promise<void>;
}
interface ServeInput {
  home: string;
  port: number;
  config?: { execution: { mode: 'LOCAL_PAPER' } };
}
export interface CliPorts {
  templatePath: string;
  createRuntime(input: StandaloneInput): Promise<Runtime>;
  startServer(input: ServeInput): Promise<CliServer>;
  startLegacyServer(input: ServeInput): Promise<CliServer>;
  launchNative(input: {
    runtime: Runtime;
    args: string[];
    scopes: string[];
  }): Promise<{ code: number }>;
  migrate(input: { sourceHome: string; home: string }): Promise<unknown>;
  output(text: string): void;
  report(error: unknown): void;
  setExitCode(code: number): void;
  onStop(handler: () => void): () => void;
}

function command(input: unknown): ReturnType<typeof parseCliArguments> {
  try {
    return parseCliArguments(input);
  } catch (error) {
    const messages: Record<string, string> = {
      COMMAND_UNKNOWN:
        '命令：serve | serve-legacy | init | doctor | tools | run | native | migrate。',
      SOURCE_REQUIRED: '迁移需要显式--from-harness <旧DSH_HOME>。',
      PROMPT_REQUIRED: 'run需要问题文字。',
      CLI_OPTION_VALUE_REQUIRED: '命令行选项缺少值。',
      CLI_OPTION_UNKNOWN: '未知命令行选项。',
    };
    const code = error instanceof Error && messages[error.message] ? error.message : 'CLI_INVALID';
    throw new TradingError(code, messages[code] ?? '命令参数、目录、端口或权限范围无效。');
  }
}

/** Host-only CLI composition. No approval/submission callback is exposed here. */
export function createCli(ports: CliPorts) {
  return async (input: unknown): Promise<number> => {
    const request = command(input);
    const home = resolveCliHome(request.home);
    if (request.command === 'init') {
      const path = initializeCliHome(home, ports.templatePath);
      ports.output(
        `Created ${path}. Configure only the provider/environment variable names you intend to use.`,
      );
      return 0;
    }
    if (request.command === 'migrate') {
      ports.output(
        JSON.stringify(await ports.migrate({ sourceHome: request.sourceHome, home }), null, 2),
      );
      return 0;
    }
    const config =
      'localPaper' in request && request.localPaper
        ? { execution: { mode: 'LOCAL_PAPER' as const } }
        : undefined;
    if (request.command === 'serve') {
      const server = await (request.legacy ? ports.startLegacyServer : ports.startServer)({
        home,
        config,
        port: request.port,
      });
      let unsubscribe = (): void => {};
      let stopped = false;
      const stop = (): void => {
        if (stopped) return;
        stopped = true;
        unsubscribe();
        void Promise.resolve()
          .then(() => server.close())
          .then(
            () => ports.setExitCode(0),
            (error: unknown) => {
              ports.report(error);
              ports.setExitCode(1);
            },
          );
      };
      try {
        ports.output(
          `trading agent ${FRAMEWORK.applicationVersion}\nLocal data: ${home}\nBroker: ${server.runtime.service.capabilities().brokerAccess} · Execution: ${server.runtime.config.execution.mode}\nOpen: ${server.url}`,
        );
        unsubscribe = ports.onStop(stop);
        if (stopped) unsubscribe();
      } catch (error) {
        unsubscribe();
        try {
          await server.close();
        } catch (cleanupError) {
          throw new AggregateError([error, cleanupError], 'CLI startup and cleanup failed.', {
            cause: error,
          });
        }
        throw error;
      }
      return 0;
    }
    const runtime = await ports.createRuntime({ home, config });
    try {
      if (request.command === 'native') {
        return (await ports.launchNative({ runtime, args: request.args, scopes: request.scopes }))
          .code;
      }
      if (request.command === 'doctor') {
        ports.output(
          JSON.stringify(
            {
              runtime: FRAMEWORK,
              dataDirectory: home,
              capabilities: runtime.service.capabilities(),
              operationCount: runtime.service.bootstrap().catalog.length,
            },
            null,
            2,
          ),
        );
      } else if (request.command === 'tools') {
        const scopes: readonly string[] = request.scopes;
        const native = CliNativeToolsSchema.parse(runtime.config.pi.native.tools).filter((name) =>
          scopes.includes(COMPUTER_TOOL_GRANTS[name]),
        );
        ports.output(
          JSON.stringify(
            {
              ...runtime.service.taskRuntime.inventory(native),
              tools: runtime.service
                .modelTools(request.scopes)
                .map(({ name, description, parameters }) => ({ name, description, parameters })),
              nativeAvailable: runtime.service.capabilities().computer,
              externalTools:
                'Loaded by explicit native resource configuration; inspect native session for final count.',
            },
            null,
            2,
          ),
        );
      } else {
        const chat = request.chat
          ? runtime.service.conversations.get(request.chat)
          : runtime.service.conversations.create({ title: request.prompt.slice(0, 80) });
        const result = await runtime.service.sendChat({
          id: chat.id,
          message: request.prompt,
          ...(request.scopes ? { allowedScopes: request.scopes } : {}),
        });
        const reply = CliConversationReplySchema.parse(result);
        ports.output(reply.messages.at(-1)?.content ?? '');
        ports.output(`\nConversation: ${reply.id}`);
      }
      return 0;
    } finally {
      await runtime.close();
    }
  };
}
