export type FileErrorFactory = (
  code: string,
  message: string,
  status?: number,
  details?: Record<string, unknown>,
) => Error;
export interface FileImportInput {
  name: string;
  content?: string;
  mimeType?: string;
  dataBase64?: string;
}
export interface PdfFileMetadata {
  parser: 'pdfjs-dist';
  parserVersion: '6.5.438';
  status: 'TEXT' | 'NO_TEXT';
  pageCount: number;
  pages: Array<{ number: number; text: string }>;
}
export interface FileData {
  name: string;
  mimeType: string;
  content?: string;
  dataBase64?: string;
  bytes: number;
  parsed: unknown;
  pdf?: PdfFileMetadata;
  checksum: string;
  createdAt: string;
}
export interface FileRecord extends FileData {
  id: string;
  revision: number;
  [metadata: string]: unknown;
}
export interface EventInspection {
  rows: Record<string, unknown>[];
  uniqueEvents: number;
  duplicates: number;
  totals: Record<string, string>;
  ledgerUpdated: false;
}
export interface FilePorts {
  records: {
    require(id: string): FileRecord;
    list(limit: number): FileRecord[];
    save(id: string, body: FileData): FileRecord;
  };
  prepare(input: FileImportInput): FileData;
  chats: {
    read(id: string): { title: string; messages: Array<{ role: string; content: string }> };
  };
  newId(): string;
  fail: FileErrorFactory;
  listLimit: number;
}

function requireValue(
  value: unknown,
  fail: FileErrorFactory,
  code: string,
  message: string,
): asserts value {
  if (!value) throw fail(code, message);
}

/** Quoted CSV is parsed as data, including embedded newlines; spreadsheet formulas are not run. */
export function parseCsv(text: string, fail: FileErrorFactory): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let closed = false;
  for (let index = 0; index < text.length; index++) {
    const character = text.charAt(index);
    if (quoted) {
      if (character === '"') {
        if (text.charAt(index + 1) === '"') {
          cell += '"';
          index++;
        } else {
          quoted = false;
          closed = true;
        }
      } else cell += character;
      continue;
    }
    if (character === '"') {
      requireValue(cell === '' && !closed, fail, 'INVALID_CSV', 'CSV引号位置无效。');
      quoted = true;
    } else if (character === ',') {
      row.push(cell);
      cell = '';
      closed = false;
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && text.charAt(index + 1) === '\n') index++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      closed = false;
    } else {
      requireValue(!closed, fail, 'INVALID_CSV', 'CSV引号后只能是分隔符。');
      cell += character;
    }
  }
  requireValue(!quoted, fail, 'INVALID_CSV', 'CSV引号未闭合。');
  if (cell || row.length || closed) {
    row.push(cell);
    rows.push(row);
  }
  const headerRow = rows.shift();
  if (!headerRow) return [];
  const headers = headerRow.map((value, index) =>
    index === 0 ? value.replace(/^\uFEFF/, '') : value,
  );
  requireValue(
    headers.every(
      (header) => header && !['__proto__', 'constructor', 'prototype'].includes(header),
    ) && new Set(headers).size === headers.length,
    fail,
    'INVALID_CSV',
    'CSV字段名为空、重复或不受支持。',
  );
  return rows
    .filter((values) => !(values.length === 1 && values[0] === ''))
    .map((values) => {
      requireValue(values.length === headers.length, fail, 'INVALID_CSV', 'CSV行列数不一致。');
      return Object.fromEntries(headers.map((header, index) => [header, values[index] ?? '']));
    });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Exact cents only. Duplicate identifiers with different facts are conflicts, never inferred fills. */
export function inspectEvents(rows: unknown, fail: FileErrorFactory): EventInspection {
  requireValue(Array.isArray(rows), fail, 'INVALID_EVENTS', '事件导入需要数组。');
  const byId = new Map<string, Record<string, unknown>>();
  const currencies = new Map<string, bigint>();
  let duplicates = 0;
  const stable = (value: Record<string, unknown>): string =>
    JSON.stringify(
      Object.fromEntries(
        Object.entries(value).sort(([left], [right]) => left.localeCompare(right)),
      ),
    );
  for (const row of rows) {
    requireValue(isRecord(row), fail, 'INVALID_EVENTS', '事件必须是对象。');
    const id = row.event_id ?? row.id;
    requireValue(
      typeof id === 'string' && id.length > 0,
      fail,
      'EVENT_ID_REQUIRED',
      '每条事件必须有稳定event_id，不能用日期金额猜重复。',
    );
    const prior = byId.get(id);
    if (prior) {
      if (stable(prior) !== stable(row))
        throw fail('EVENT_CONFLICT', '同一事件ID内容冲突，未导入。', 409, { id });
      duplicates++;
      continue;
    }
    byId.set(id, row);
    requireValue(
      typeof row.currency === 'string' && /^[A-Z]{3}$/.test(row.currency),
      fail,
      'CURRENCY_REQUIRED',
      '事件需要明确币种。',
    );
    const amount = String(row.amount);
    requireValue(
      /^-?\d{1,12}(\.\d{1,2})?$/.test(amount),
      fail,
      'INVALID_AMOUNT',
      '事件金额须为整笔金额且最多两位小数。',
    );
    const [whole = '0', fraction = ''] = amount.replace(/^-/, '').split('.');
    const cents =
      (BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))) *
      (amount.startsWith('-') ? -1n : 1n);
    currencies.set(row.currency, (currencies.get(row.currency) ?? 0n) + cents);
  }
  const totals = Object.fromEntries(
    [...currencies].map(([currency, cents]) => {
      const absolute = cents < 0n ? -cents : cents;
      return [
        currency,
        `${cents < 0n ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`,
      ];
    }),
  );
  return {
    rows: [...byId.values()],
    uniqueEvents: byId.size,
    duplicates,
    totals,
    ledgerUpdated: false,
  };
}
