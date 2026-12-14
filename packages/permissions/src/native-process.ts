import { spawn } from 'node:child_process';
import type { ChildProcess, IOType } from 'node:child_process';
import type { createNativeLaunchPlanner } from './native-launch-plan.ts';

export type NativeLaunchPlan = Awaited<ReturnType<ReturnType<typeof createNativeLaunchPlanner>>>;
export interface NativeProcessOptions {
  stdio?: IOType;
  bind(child: ChildProcess): void;
  onStop(): void;
  onChild?(child: ChildProcess, plan: NativeLaunchPlan): void | Promise<void>;
}
/** Own only the spawned process group and temporary signal listeners. Never select a shell. */
export async function runNativeProcess(
  plan: NativeLaunchPlan,
  options: NativeProcessOptions,
): Promise<{ code: number; signal: NodeJS.Signals | null; nativeHome: string }> {
  const stdio = options.stdio ?? 'inherit';
  if (!['inherit', 'pipe', 'ignore', 'overlapped'].includes(stdio))
    throw new Error('Unsupported native stdio');
  const child = spawn(plan.command, plan.args, {
    ...plan.options,
    stdio: [stdio, stdio, stdio, 'ipc'],
  });
  let stopping = false;
  const stop = (): void => {
    if (stopping) return;
    stopping = true;
    options.onStop();
    try {
      if (child.pid) process.kill(-child.pid, 'SIGKILL');
      else child.kill('SIGKILL');
    } catch {
      child.kill('SIGKILL');
    }
  };
  const signals = ['SIGINT', 'SIGTERM'] as const;
  for (const signal of signals) process.once(signal, stop);
  // Subscribe before calling any user callback; error is consumed immediately and reported after close.
  let failure: Error | undefined;
  const completed = new Promise<{
    code: number;
    signal: NodeJS.Signals | null;
    nativeHome: string;
  }>((resolve) => {
    child.once('error', (error) => {
      failure = error;
    });
    child.once('close', (code, signal) =>
      resolve({ code: code ?? 1, signal, nativeHome: plan.nativeHome }),
    );
  });
  try {
    options.bind(child);
    await options.onChild?.(child, plan);
    const result = await completed;
    if (failure) throw failure;
    return result;
  } catch (error) {
    stop();
    await completed;
    throw error;
  } finally {
    stop();
    for (const signal of signals) process.removeListener(signal, stop);
  }
}
