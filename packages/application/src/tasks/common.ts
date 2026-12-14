import type { TaskDiagnostics } from '../../../contracts/src/task-diagnostics.ts';
import { TaskDocumentSchema } from '../../../contracts/src/trading-tasks.ts';
import type {
  TaskResult,
  TradingTaskInput,
  TradingTaskName,
} from '../../../contracts/src/trading-tasks.ts';
import type {
  TaskContext,
  TaskDocument,
  TaskJson,
  TaskProviderResult,
} from '../../../domain/src/trading-task-ports.ts';
export type Missing = { field: string; reason: string };
export type Source = { label: string; source: string | null; asOf: string | null };
export type Effect = TaskResult['effects'][number];
export interface TaskState {
  diagnostics: TaskDiagnostics;
  context: TaskContext;
  missing: Missing[];
  sources: Source[];
  warnings: string[];
  effects: Effect[];
  nextActions: string[];
  status: TaskResult['status'];
}

export class TradingTaskError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = 'TradingTaskError';
    this.code = code;
    this.status = status;
  }
}

export function document(value: unknown): TaskDocument {
  return TaskDocumentSchema.parse(value);
}

export function isDocument(value: TaskJson | undefined): value is TaskDocument {
  return (
    value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value)
  );
}

export function records(value: TaskJson | undefined): TaskDocument[] {
  return Array.isArray(value) ? value.filter(isDocument) : [];
}

export function text(value: TaskJson | undefined): string | null {
  return typeof value === 'string' ? value : null;
}

export function toJson(value: unknown): TaskJson {
  // JSON serialization drops optional undefined fields, not unknown or credential fields.
  const encoded = JSON.stringify(value, (_key, child: unknown) => {
    if (typeof child === 'number' && !Number.isFinite(child))
      throw new TradingTaskError('INVALID_RESULT', '服务返回了非有限数值。', 502);
    return child;
  });
  if (encoded === undefined)
    throw new TradingTaskError('INVALID_RESULT', '任务没有返回结构化结果。', 500);
  const parsed = TaskDocumentSchema.parse({ value: JSON.parse(encoded) }).value;
  if (parsed === undefined)
    throw new TradingTaskError('INVALID_RESULT', '任务没有返回结构化结果。', 500);
  return parsed;
}

export function safeDocument(value: unknown): TaskDocument {
  return document(toJson(value));
}

export function missing(state: TaskState, field: string, reason: string): void {
  if (!state.missing.some((item) => item.field === field && item.reason === reason))
    state.missing.push({ field, reason });
}

export function requireScope(state: TaskState, scope: string): void {
  if (!state.context.allowedScopes.includes(scope)) {
    throw new TradingTaskError('SCOPE_DENIED', `本轮没有授权${scope}范围。`, 403);
  }
}

export function providerView(
  label: string,
  value: TaskProviderResult,
  state: TaskState,
): TaskDocument {
  const result = safeDocument({
    source: value.source,
    asOf: value.asOf,
    receivedAt: value.receivedAt ?? null,
    data: value.data,
    missing: value.missing ?? [],
    mode: value.mode ?? null,
    complete: value.complete ?? null,
    priceBasis: value.priceBasis ?? null,
    ...(value.nextCursor !== undefined ? { nextCursor: value.nextCursor } : {}),
  });
  state.sources.push({ label, source: value.source, asOf: value.asOf });
  for (const field of value.missing ?? []) {
    let note = '供应商未返回此项。';
    if (value.source === 'alpaca') {
      if (field === 'feed_subscription_not_independently_verified') note = '尚未独立核验订阅权限。';
      if (['greek_unit_verification', 'iv_unit_and_greek_calculation_timestamp'].includes(field))
        note = '指标单位或计算时点未核实。';
      if (field === 'option_metadata_page_incomplete' || field.startsWith('METADATA_'))
        note = '合约主档未读完或未配置。';
      if (
        [
          'reported_multiplier_missing',
          'reported_deliverables_missing',
          'open_interest_missing_for_some_contracts',
        ].includes(field)
      )
        note = '合约主档身份或数据缺失。';
    }
    missing(state, `${label}.${field}`, note);
  }
  if (!value.asOf) missing(state, `${label}.asOf`, '供应商数据时点未确认。');
  return result;
}

export function errorCode(error: unknown): string {
  return error !== null &&
    typeof error === 'object' &&
    'code' in error &&
    typeof error.code === 'string' &&
    /^[A-Z][A-Z0-9_]{0,63}$/.test(error.code)
    ? error.code
    : 'DATA_UNAVAILABLE';
}

export async function observe<T>(
  state: TaskState,
  field: string,
  work: () => T | Promise<T>,
): Promise<T | null> {
  checkpoint(state.context);
  try {
    const result = await work();
    checkpoint(state.context);
    return result;
  } catch (error) {
    checkpoint(state.context);
    if (error instanceof TradingTaskError && error.code === 'SCOPE_DENIED') throw error;
    missing(state, field, errorCode(error));
    return null;
  }
}

export function checkpoint(context: TaskContext): void {
  context.signal?.throwIfAborted();
  context.assertCurrent?.();
}

export const SCALE = 100_000_000n;
export function decimal(value: unknown): bigint | null {
  const encoded = typeof value === 'number' || typeof value === 'string' ? String(value) : '';
  if (!/^-?\d{1,14}(?:\.\d{1,8})?$/.test(encoded)) return null;
  const [whole = '0', fraction = ''] = encoded.replace(/^-/, '').split('.');
  const amount = BigInt(whole) * SCALE + BigInt(fraction.padEnd(8, '0'));
  return encoded.startsWith('-') ? -amount : amount;
}

export function format(value: bigint): string {
  const absolute = value < 0n ? -value : value;
  const fraction = String(absolute % SCALE)
    .padStart(8, '0')
    .replace(/0+$/, '');
  return `${value < 0n ? '-' : ''}${absolute / SCALE}${fraction ? '.' + fraction : ''}`;
}

export function canonical(value: TaskJson): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (isDocument(value))
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key] ?? null)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

export type TaskHandler<Name extends TradingTaskName> = (
  input: TradingTaskInput<Name>,
  state: TaskState,
) => Promise<TaskDocument>;
export type TaskRunner = (input: unknown, context: TaskContext) => Promise<TaskResult>;
