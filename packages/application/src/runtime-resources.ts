export interface CloseableRuntimeResource {
  close(): void | Promise<void>;
}
export interface RuntimeProjection {
  flush(): unknown;
}
export interface RuntimeResourceFactories<
  Ledger extends CloseableRuntimeResource,
  Runner,
  Service extends CloseableRuntimeResource,
  Projection extends RuntimeProjection,
> {
  createLedger(): Ledger;
  createRunner(): Runner;
  createService(ledger: Ledger, runner: Runner): Service;
  createProjection(ledger: Ledger, service: Service): Projection;
  closeRunner(runner: Runner): void | Promise<void>;
}
export interface OwnedRuntimeResources<Ledger, Runner, Service, Projection> {
  readonly ledger: Ledger;
  readonly runner: Runner;
  readonly service: Service;
  readonly ledgerEvents: Projection;
  close(): Promise<void>;
}

/** Own resources after each factory returns. Factories own cleanup before that transfer. */
export async function createRuntimeResources<
  Ledger extends CloseableRuntimeResource,
  Runner,
  Service extends CloseableRuntimeResource,
  Projection extends RuntimeProjection,
>(
  factories: RuntimeResourceFactories<Ledger, Runner, Service, Projection>,
): Promise<OwnedRuntimeResources<Ledger, Runner, Service, Projection>> {
  let ledger: Ledger | undefined;
  let runner: { resource: Runner } | undefined;
  let service: Service | undefined;
  let closing: Promise<void> | undefined;
  function close(): Promise<void> {
    if (closing) return closing;
    closing = Promise.resolve().then(async () => {
      const failures: unknown[] = [];
      if (service) {
        try {
          await service.close();
        } catch (error) {
          failures.push(error);
        }
      }
      if (runner) {
        try {
          await factories.closeRunner(runner.resource);
        } catch (error) {
          failures.push(error);
        }
      }
      if (ledger) {
        try {
          await ledger.close();
        } catch (error) {
          failures.push(error);
        }
      }
      if (failures.length) throw new AggregateError(failures, 'Runtime resource cleanup failed.');
    });
    return closing;
  }
  try {
    ledger = factories.createLedger();
    runner = { resource: factories.createRunner() };
    service = factories.createService(ledger, runner.resource);
    const ledgerEvents = factories.createProjection(ledger, service);
    ledgerEvents.flush();
    return { ledger, runner: runner.resource, service, ledgerEvents, close };
  } catch (error) {
    try {
      await close();
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Runtime startup and cleanup failed.', {
        cause: error,
      });
    }
    throw error;
  }
}
