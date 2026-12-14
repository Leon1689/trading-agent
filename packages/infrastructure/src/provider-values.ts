import { z } from 'zod';
import { BookPriceSchema } from '../../contracts/src/prediction-depth.ts';
import type { ProviderJson } from '../../contracts/src/read-transport.ts';
import { ProviderSettingsSchema } from '../../contracts/src/provider-settings.ts';
import type { ProviderSettings } from '../../contracts/src/provider-settings.ts';
import { ProviderError } from '../../domain/src/provider-error.ts';

export type ProviderRow = Record<string, ProviderJson>;
export type ReadArguments = Record<string, unknown>;
export type ReadParams = Record<string, string | number | boolean | null | undefined>;
export type ProviderEnvelope<T = ProviderJson> = {
  source: string;
  asOf: string | null;
  receivedAt: string;
  mode: string;
  data: T;
  missing: string[];
  complete?: boolean;
  [key: string]: unknown;
};
export function reject(code: string, message: string, status?: number): never {
  throw new ProviderError(code, message, status);
}
export function integer(value: unknown, label: string, min: number, max: number): number {
  const result = z.number().int().min(min).max(max).safeParse(value);
  if (!result.success) reject('INVALID_INPUT', `${label} is outside its allowed range`);
  return result.data;
}
export function string(value: unknown, label: string, pattern: RegExp, max = 200): string {
  const result = z.string().max(max).regex(pattern).safeParse(value);
  if (!result.success) reject('INVALID_INPUT', `${label} is invalid`);
  return result.data;
}
export function symbol(value: unknown): string {
  return string(value, 'symbol', /^[A-Z0-9][A-Z0-9.\-^/]{0,23}$/i, 24).toUpperCase();
}
export function day(value: unknown, label: string): string {
  const text = string(value, label, /^\d{4}-\d{2}-\d{2}$/, 10);
  const parsed = Date.parse(text);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== text)
    reject('INVALID_INPUT', `${label} is not a calendar date`);
  return text;
}
export function range(args: ReadArguments, required = false): { from?: string; to?: string } {
  if (required && (!args.from || !args.to)) reject('INVALID_INPUT', 'from and to are required');
  const result: { from?: string; to?: string } = {};
  if (args.from !== undefined) result.from = day(args.from, 'from');
  if (args.to !== undefined) result.to = day(args.to, 'to');
  if (result.from && result.to && result.from > result.to)
    reject('INVALID_INPUT', 'from must not follow to');
  return result;
}
export function enumOf<const T extends readonly [string, ...string[]]>(
  value: unknown,
  label: string,
  values: T,
): T[number] {
  const result = z.enum(values).safeParse(value);
  if (!result.success) reject('INVALID_INPUT', `${label} must be one of ${values.join(', ')}`);
  return result.data;
}
export function decimal(value: unknown): string | null {
  if (
    (typeof value !== 'number' && typeof value !== 'string') ||
    (typeof value === 'string' &&
      !/^-?\d{1,30}(?:\.\d{1,30})?(?:[eE][+-]?\d{1,3})?$/.test(value)) ||
    !Number.isFinite(Number(value))
  )
    return null;
  return String(value);
}
const observationTime = z.iso.datetime({ offset: true });
export function instant(value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0 || value >= 1e14) return null;
    const millis = value < 1e11 ? value * 1000 : value;
    if (!Number.isSafeInteger(millis)) return null;
    return new Date(millis).toISOString();
  }
  if (typeof value !== 'string') return null;
  const normalized = value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  if (!observationTime.safeParse(normalized).success) return null;
  const parsed = Date.parse(normalized);
  if (!Number.isFinite(parsed)) return null;
  const iso = new Date(parsed).toISOString();
  return /^\d{4}-/.test(iso) ? iso : null;
}
const rowSchema = z.record(z.string(), z.json());
export function rows(value: unknown): ProviderRow[] {
  const parsed = z.array(rowSchema).safeParse(value);
  if (!parsed.success) reject('UPSTREAM_SCHEMA', 'Provider returned an unexpected row format', 502);
  return parsed.data;
}
export function upstreamObject(value: unknown): ProviderRow {
  const parsed = rowSchema.safeParse(value);
  if (!parsed.success)
    reject('UPSTREAM_SCHEMA', 'Provider returned an unexpected object format', 502);
  return parsed.data;
}
export function latest(values: readonly (string | null)[]): string | null {
  return (
    values
      .filter((value): value is string => value !== null)
      .sort()
      .at(-1) ?? null
  );
}
export function safeUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}
export function scrub(value: ProviderJson): ProviderJson {
  if (Array.isArray(value)) return value.map(scrub);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !/secret|password|token|api.?key|authorization|cookie/i.test(key))
      .map(([key, item]) => [key, scrub(item)]),
  );
}
export function resolveConfig(value: unknown): ProviderSettings {
  const parsed = ProviderSettingsSchema.safeParse(value);
  if (!parsed.success) reject('INVALID_CONFIG', 'Read provider configuration is invalid');
  return parsed.data;
}
export function envelope<T>(
  source: string,
  data: T,
  options: { asOf?: string | null; mode?: string; missing?: string[]; [key: string]: unknown } = {},
): ProviderEnvelope<T> {
  const { asOf = null, mode = 'live', missing = [], ...extra } = options;
  return { source, asOf, receivedAt: new Date().toISOString(), mode, data, missing, ...extra };
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export function readArguments(value: unknown, label: string): ReadArguments {
  const parsed = z.record(z.string(), z.unknown()).safeParse(value);
  if (!parsed.success) reject('INVALID_INPUT', `${label} must be an object`);
  return parsed.data;
}
export function probability(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const result = BookPriceSchema.safeParse(value);
  if (!result.success)
    reject(
      'UPSTREAM_SCHEMA',
      'Prediction payout price is not a supported decimal between zero and one',
      502,
    );
  return typeof value === 'string' ? value : result.data;
}
