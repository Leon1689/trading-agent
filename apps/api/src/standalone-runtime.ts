import { acquireHomeRuntime } from '../../../packages/infrastructure/src/home-maintenance.ts';
import { FRAMEWORK } from '../../../packages/contracts/src/standalone-runtime.ts';
import type {
  ComputerContext,
  ComputerPolicy,
} from '../../../packages/contracts/src/computer-policy.ts';
import type { DeploymentConfiguration } from '../../../packages/contracts/src/deployment-config.ts';
import { createApplicationConfigLoader } from '../../../packages/infrastructure/src/application-config-loader.ts';
import { prepareStandaloneHome } from '../../../packages/infrastructure/src/standalone-home.ts';
import { Ledger } from '../../../packages/infrastructure/src/options-ledger-host.ts';
import { createLedgerEventProjector } from '../../../packages/infrastructure/src/ledger-event-projector.ts';
import { readLedgerEventOrigin } from '../../../packages/infrastructure/src/ledger-event-origin.ts';
import type { LedgerOriginSource } from '../../../packages/infrastructure/src/ledger-event-origin.ts';
import { createRuntimeResources } from '../../../packages/application/src/runtime-resources.ts';
import type {
  createTradingHostClass,
  TradingHostInput,
  TradingHostRunner,
  TradingHostProviders,
} from '../../../packages/infrastructure/src/trading-host.ts';

export type StandaloneRunner = TradingHostRunner & { close?(): void | Promise<void> };
export type StandaloneService = InstanceType<ReturnType<typeof createTradingHostClass>>;
export interface StandaloneInput {
  home?: unknown;
  config?: unknown;
  providers?: TradingHostProviders;
  runner?: StandaloneRunner;
  /** A launch-time credential isolated from provider, file, network and child-process settings. */
  modelCredential?: string;
  personalJournal?: boolean;
  now?: () => number;
}
export interface StandaloneBindings {
  sourceRoot: string;
  resolveConfig(input: unknown): DeploymentConfiguration;
  computerPolicy(
    input: DeploymentConfiguration['computer'],
    context: Omit<ComputerContext, 'defaultToolBinDir'>,
  ): ComputerPolicy;
  createRunner(
    config: DeploymentConfiguration['pi'],
    options: {
      sessionDir: string;
      computer: ComputerPolicy;
      cwd: string;
      env?: Record<string, string>;
    },
  ): StandaloneRunner;
  createService(input: TradingHostInput): StandaloneService;
}

/** Composition only: no route or task can call this to discover application services. */
export function createStandaloneApplication(bindings: StandaloneBindings): StandaloneApplication {
  const loadApplicationConfig = createApplicationConfigLoader(bindings.resolveConfig);
  async function createStandaloneRuntime(input: StandaloneInput = {}): Promise<StandaloneRuntime> {
    const paths = prepareStandaloneHome(input.home, bindings.sourceRoot);
    const releaseHome = acquireHomeRuntime(paths.home);
    try {
      const config = loadApplicationConfig(paths.home, input.config);
      const computer = bindings.computerPolicy(config.computer, paths.computerContext);
      let originSource: LedgerOriginSource | undefined;
      const resources = await createRuntimeResources({
        createLedger: () =>
          new Ledger(paths.ledgerPath, { eventOrigin: () => readLedgerEventOrigin(originSource) }),
        createRunner: () =>
          input.runner ??
          bindings.createRunner(config.pi, {
            sessionDir: paths.sessionDirectory,
            computer,
            cwd: computer.workspace,
            ...(input.modelCredential === undefined
              ? {}
              : {
                  env: config.pi.enabled ? { [config.pi.apiKeyEnv]: input.modelCredential } : {},
                }),
          }),
        createService: (ledger, runner) => {
          const service = bindings.createService({
            path: paths.storePath,
            config,
            ledger,
            providers: input.providers,
            runner,
            now: input.now,
          });
          originSource = service.store;
          return service;
        },
        createProjection: (ledger, service) =>
          createLedgerEventProjector({
            database: service.store.db,
            source: ledger,
            events: service.businessEvents,
            now: input.now,
          }),
        closeRunner: (runner) => runner.close?.(),
      });
      let closing: Promise<void> | undefined;
      const close = (): Promise<void> =>
        (closing ??= resources.close().then(() => {
          releaseHome();
        }));
      return {
        ...resources,
        ...(input.personalJournal === true ? { personalJournal: true } : {}),
        close,
        home: paths.home,
        config,
        computer,
        framework: FRAMEWORK,
      };
    } catch (error) {
      // Failed cleanup may still own resources; retain the barrier for manual inspection.
      if (!(error instanceof AggregateError)) releaseHome();
      throw error;
    }
  }
  return { createStandaloneRuntime, loadApplicationConfig };
}

export interface StandaloneRuntime {
  personalJournal?: boolean;
  close(): Promise<void>;
  home: string;
  config: DeploymentConfiguration;
  computer: ComputerPolicy;
  framework: typeof FRAMEWORK;
  ledger: Ledger;
  runner: StandaloneRunner;
  service: StandaloneService;
  ledgerEvents: ReturnType<typeof createLedgerEventProjector>;
}
export interface StandaloneApplication {
  createStandaloneRuntime(input?: StandaloneInput): Promise<StandaloneRuntime>;
  loadApplicationConfig: ReturnType<typeof createApplicationConfigLoader>;
}
