import { createNativeToolDispatcher } from './native-tool-dispatcher.ts';
import { createNativeNetworkProxy } from '../../permissions/src/native-network-proxy.ts';
import { runNativeProcess } from '../../permissions/src/native-process.ts';
import type {
  NativeLaunchPlan,
  NativeProcessOptions,
} from '../../permissions/src/native-process.ts';
import type { NativeNetworkProxy } from '../../contracts/src/native-network.ts';

type DispatcherInput = Parameters<typeof createNativeToolDispatcher>[0];
export interface NativeLauncherPorts {
  prepare(proxy?: NativeNetworkProxy): Promise<NativeLaunchPlan>;
  tools(signal: AbortSignal): DispatcherInput['tools'];
  configuration: unknown;
  stdio?: NativeProcessOptions['stdio'];
  onChild?: NativeProcessOptions['onChild'];
}
/** Compose capability-only tools, transport and owned process lifecycle; no full TradingService. */
export async function runNativeTrading(
  ports: NativeLauncherPorts,
): Promise<{ code: number; signal: NodeJS.Signals | null; nativeHome: string }> {
  const controller = new AbortController();
  let proxy: NativeNetworkProxy | undefined;
  let dispatcher: ReturnType<typeof createNativeToolDispatcher> | undefined;
  try {
    let plan = await ports.prepare();
    if (plan.networkTargets.length) {
      proxy = await createNativeNetworkProxy(plan.networkTargets);
      plan = await ports.prepare(proxy);
    }
    const tools = ports.tools(controller.signal);
    // Construct and validate the dispatcher before starting a process.
    let send: DispatcherInput['send'] = () => {};
    dispatcher = createNativeToolDispatcher({
      tools,
      configuration: ports.configuration,
      signal: controller.signal,
      send: (reply) => send(reply),
    });
    const activeDispatcher = dispatcher;
    return await runNativeProcess(plan, {
      stdio: ports.stdio,
      onChild: ports.onChild,
      onStop: () => controller.abort(),
      bind: (child) => {
        send = (reply) => {
          if (child.connected) child.send(reply, () => {});
        };
        child.on('message', activeDispatcher.receive);
      },
    });
  } finally {
    controller.abort();
    dispatcher?.close();
    await proxy?.close();
  }
}
