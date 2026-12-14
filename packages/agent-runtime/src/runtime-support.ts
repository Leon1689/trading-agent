import type { z } from 'zod';
import type { Usage } from '@earendil-works/pi-ai';
import {
  NativeRunnerConfigurationSchema,
  PiRunnerConfigurationSchema,
} from '../../contracts/src/pi-runner-config.ts';

import { PiRunError } from '../../contracts/src/pi-runtime-error.ts';
export { PiRunError } from '../../contracts/src/pi-runtime-error.ts';
export function resolveNativeRunnerConfig(
  input: unknown,
): z.output<typeof NativeRunnerConfigurationSchema> {
  const parsed = NativeRunnerConfigurationSchema.safeParse(input);
  if (!parsed.success) throw new PiRunError('CONFIG_ERROR', 'Pi runtime configuration is invalid');
  return parsed.data.enabled ? parsed.data : { enabled: false as const };
}
export function resolveCompatibilityRunnerConfig(
  input: unknown,
):
  | Exclude<z.output<typeof PiRunnerConfigurationSchema>, { enabled: true }>
  | Omit<Extract<z.output<typeof PiRunnerConfigurationSchema>, { enabled: true }>, 'native'> {
  const parsed = PiRunnerConfigurationSchema.safeParse(input);
  if (!parsed.success) throw new PiRunError('CONFIG_ERROR', 'Pi runtime configuration is invalid');
  if (!parsed.data.enabled) return { enabled: false as const };
  const { native: _native, ...result } = parsed.data;
  return result;
}
export const PI_FRAMEWORK = Object.freeze({
  name: '@earendil-works/pi-coding-agent',
  version: '1.6.0',
  runtime: 'AgentSession',
  persistence: 'SessionManager JSONL',
});
export const emptyUsage = (): Usage => ({
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
});
export { redactCredential, redactModelMessages } from './credential-redaction.ts';
export function publicToolErrorCode(error: unknown): string {
  const value =
    error && typeof error === 'object' && 'error' in error ? (error.error ?? error) : error;
  return value &&
    typeof value === 'object' &&
    'code' in value &&
    typeof value.code === 'string' &&
    /^[A-Z][A-Z0-9_]{0,63}$/.test(value.code)
    ? value.code
    : 'TOOL_FAILED';
}
export function nativeToolFailure(error: unknown): {
  content: { type: 'text'; text: string }[];
  details: { code: string };
  isError: boolean;
} {
  const code = publicToolErrorCode(error);
  return {
    content: [
      {
        type: 'text' as const,
        text: `Tool failed (${code}). No successful operation or external state change is established.`,
      },
    ],
    details: { code },
    isError: true,
  };
}
export function compatibilityToolFailure(error: unknown): {
  content: { type: 'text'; text: string }[];
  details: { code: string };
  isError: boolean;
} {
  const code = publicToolErrorCode(error);
  return {
    content: [
      {
        type: 'text' as const,
        text: `Tool failed (${code}). No success or external state change is established; inspect the workbench for actionable details.`,
      },
    ],
    details: { code },
    isError: true,
  };
}
export function runtimeAbortError(signal: AbortSignal): PiRunError {
  return signal.reason instanceof PiRunError
    ? signal.reason
    : new PiRunError('CANCELLED', 'The research turn was cancelled', 499);
}
export function untilRuntimeAbort<T>(promise: PromiseLike<T> | T, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(runtimeAbortError(signal));
  return new Promise((resolve, reject) => {
    const abort = (): void => {
      signal.removeEventListener('abort', abort);
      reject(runtimeAbortError(signal));
    };
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve(promise).then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', abort);
        reject(error);
      },
    );
  });
}

export interface RuntimeUsage extends Usage {
  modelCalls: number;
  toolCalls: number;
  executedToolCalls: number;
  maxTokensPerResponse: number;
}
