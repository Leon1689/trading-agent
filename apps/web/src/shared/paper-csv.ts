import { z } from 'zod';
export function invalid(): never {
  throw new Error('INVALID_PAPER_STATEMENT');
}
export const limit = 2 * 1024 * 1024;
export const months =
  'January February March April May June July August September October November December'.split(
    ' ',
  );
export function date(year: string, month: number, day: string): string {
  const raw = year + '-' + String(month + 1).padStart(2, '0') + '-' + day.padStart(2, '0');
  return z.iso.date().safeParse(raw).success ? raw : invalid();
}
export function statementDate(text: string): string {
  if (z.iso.date().safeParse(text).success) return text;
  const parts = /^([A-Z][a-z]+) (\d{1,2}), (20\d\d)$/.exec(text);
  if (!parts) return invalid();
  return date(parts[3]!, months.indexOf(parts[1]!), parts[2]!);
}
export function scaled(text: string, scale: number): bigint {
  if (!/^-?(?:\d{1,16}|\d{1,3}(?:,\d{3}){1,5})(?:\.\d{1,30})?$/.test(text)) invalid();
  const [whole = '', fraction = ''] = text.replaceAll(',', '').split('.');
  if (/[1-9]/.test(fraction.slice(scale))) invalid();
  return BigInt(whole + fraction.slice(0, scale).padEnd(scale, '0'));
}
export const cents = (text: string): number => {
  const result = Number(scaled(text, 2));
  return Number.isSafeInteger(result) ? result : invalid();
};
// Quoted commas, doubled quotes, CRLF and embedded newlines are legal. Do not guess delimiters.
export function* rows(input: string): Generator<string[]> {
  if (input.length > limit || input.includes('\0')) invalid();
  const text = input.replace(/^\ufeff/, '');
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let closed = false;
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i] ?? '\n';
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (ch === ',' || ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.length > 256) invalid();
      cell = '';
      closed = false;
      if (ch !== ',') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        if (row.some(Boolean)) yield row;
        row = [];
      }
    } else if (closed) invalid();
    else if (ch === '"') {
      if (cell) invalid();
      quoted = true;
    } else cell += ch;
    if (cell.length > 65536) invalid();
  }
  if (quoted) invalid();
}

export async function readPaperCsv(file: File, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  if (file.size <= 0 || file.size > limit) invalid();
  const content = await file.arrayBuffer();
  signal.throwIfAborted();
  if (content.byteLength !== file.size) invalid();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(content);
  } catch {
    return invalid();
  }
}
