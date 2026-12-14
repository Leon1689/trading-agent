import { CashMovementSchema } from './cash-reconciliation.ts';
import type { z } from 'zod';
const csvErrorMessages = {
  SIZE: 'CSV为空或超出2 MiB文本限制。',
  COLUMNS: '现金CSV必须为7列。',
  ROWS: '现金CSV最多2000条现金流。',
  QUOTE_POSITION: 'CSV引号位置无效。',
  QUOTE_DELIMITER: 'CSV引号闭合后只能出现分隔符。',
  UNCLOSED_QUOTE: 'CSV引号未闭合。',
  HEADER: 'CSV表头必须为 eventId,accountId,currency,at,netAmount,kind,sourceRef。',
  ROW_COLUMNS: 'CSV第{row}行不是7列。',
  ROW_VALUES: 'CSV第{row}行的身份、金额、时区或类别无效。',
} as const;
export type CashMovementCsvErrorCode = keyof typeof csvErrorMessages;

/** Structured parser failures; original messages remain stable for non-UI callers. */
export class CashMovementCsvError extends Error {
  readonly code: CashMovementCsvErrorCode;
  readonly row: number | undefined;
  constructor(code: CashMovementCsvErrorCode, row?: number) {
    super(csvErrorMessages[code].replace('{row}', String(row)));
    this.name = 'CashMovementCsvError';
    this.code = code;
    this.row = row;
  }
}

const header = ['eventId', 'accountId', 'currency', 'at', 'netAmount', 'kind', 'sourceRef'];
/** Bounded RFC-style CSV input. Every row is an actual separately booked net movement, not a trade estimate. */
export function parseCashMovementCsv(source: string): z.infer<typeof CashMovementSchema>[] {
  if (!source || source.length > 2_097_152) throw new CashMovementCsvError('SIZE');
  const input = source.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let closed = false;
  const pushField = (): void => {
    row.push(field);
    field = '';
    closed = false;
    if (row.length > 7) throw new CashMovementCsvError('COLUMNS');
  };
  const pushRow = (): void => {
    pushField();
    rows.push(row);
    row = [];
    if (rows.length > 2001) throw new CashMovementCsvError('ROWS');
  };
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else field += char;
      continue;
    }
    if (char === '"') {
      if (field || closed) throw new CashMovementCsvError('QUOTE_POSITION');
      quoted = true;
      continue;
    }
    if (char === ',') {
      pushField();
      continue;
    }
    if (char === '\r' || char === '\n') {
      if (char === '\r' && input[i + 1] === '\n') i++;
      pushRow();
      continue;
    }
    if (closed) throw new CashMovementCsvError('QUOTE_DELIMITER');
    field += char;
  }
  if (quoted) throw new CashMovementCsvError('UNCLOSED_QUOTE');
  if (field || row.length || closed) pushRow();
  const first = rows.shift();
  if (!first || first.length !== 7 || first.some((value, index) => value !== header[index]))
    throw new CashMovementCsvError('HEADER');
  return rows.map((values, index) => {
    if (values.length !== 7) throw new CashMovementCsvError('ROW_COLUMNS', index + 2);
    const parsed = CashMovementSchema.safeParse(
      Object.fromEntries(header.map((key, i) => [key, values[i]])),
    );
    if (!parsed.success) throw new CashMovementCsvError('ROW_VALUES', index + 2);
    return parsed.data;
  });
}
export const cashMovementCsvHeader = header.join(',') + '\n';
