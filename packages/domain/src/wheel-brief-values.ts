import type { TaskDocument } from './trading-task-ports.ts';
// Display calculations use fixed-point decimals; unknown evidence never becomes zero.
export const SCALE = 100_000_000n;
export function fixed(value: unknown): bigint | null {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  if (!/^-?\d{1,14}(?:\.\d{1,8})?$/.test(text)) return null;
  const [whole = '0', fraction = ''] = text.replace(/^-/, '').split('.');
  const result = BigInt(whole) * SCALE + BigInt(fraction.padEnd(8, '0'));
  return text.startsWith('-') ? -result : result;
}
export function formatted(value: bigint | null): string | null {
  if (value === null) return null;
  const absolute = value < 0n ? -value : value;
  const fraction = String(absolute % SCALE)
    .padStart(8, '0')
    .replace(/0+$/, '');
  return `${value < 0n ? '-' : ''}${absolute / SCALE}${fraction ? '.' + fraction : ''}`;
}
export function doc(value: unknown): TaskDocument {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as TaskDocument)
    : {};
}
export function rows(value: unknown): TaskDocument[] {
  return Array.isArray(value) ? value.map(doc) : [];
}
export function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}
export function positiveInteger(value: unknown): bigint | null {
  const result = fixed(value);
  return result !== null && result > 0n && result % SCALE === 0n ? result : null;
}
export function expiry(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const date = /^\d{8}$/.test(value)
    ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}`
    : value;
  const time = Date.parse(date + 'T00:00:00Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(time) &&
    new Date(time).toISOString().slice(0, 10) === date
    ? date
    : null;
}
