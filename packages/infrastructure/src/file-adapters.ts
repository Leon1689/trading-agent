import { parseWireJson } from '../../contracts/src/wire-json.ts';
import type { EventInspection } from '../../domain/src/files.ts';
import {
  PdfExtractionSchema,
  PdfParseRequestSchema,
  PDF_MAX_BYTES,
  decodePdfBytes,
} from '../../contracts/src/pdf-document.ts';
import type { PdfExtraction } from '../../contracts/src/pdf-document.ts';
import { decodeImageBytes, imageMimeTypes } from '../../contracts/src/image-bytes.ts';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { FileService } from '../../application/src/files.ts';
import { fileIdSchema, fileImportSchema, reportSaveSchema } from '../../contracts/src/files.ts';
import { parseCsv } from '../../domain/src/files.ts';
import type {
  FileData,
  FileErrorFactory,
  FileImportInput,
  FileRecord,
} from '../../domain/src/files.ts';

export interface FileStore {
  require(kind: string, id: string): unknown;
  list(kind: string, options: { limit: number }): unknown[];
  put(kind: string, id: string, value: object, revision: number): unknown;
}
export interface FileLimits {
  imageBytes: number;
  textFileBytes: number;
  listLimit?: number;
}
const fileSchema = z
  .object({
    id: z.string(),
    revision: z.number().int().positive(),
    name: z.string(),
    mimeType: z.string(),
    content: z.string().optional(),
    dataBase64: z.string().optional(),
    bytes: z.number().int().nonnegative(),
    parsed: z.unknown(),
    checksum: z.string(),
    createdAt: z.string(),
    pdf: PdfExtractionSchema.optional(),
  })
  .passthrough();
const chatSchema = z.object({
  title: z.string(),
  messages: z.array(z.object({ role: z.string(), content: z.string() })),
});

function prepareFile(input: FileImportInput, limits: FileLimits, fail: FileErrorFactory): FileData {
  if (!input.name || input.name.length > 160 || /[\/\\\x00]/.test(input.name))
    throw fail('INVALID_NAME', '文件名不能包含路径。');
  if (input.content !== undefined && input.dataBase64 !== undefined)
    throw fail('CONFLICTING_FILE_CONTENT', '文本和图片内容不能同时提供；请明确一种文件格式。');
  const mimeType =
    input.mimeType ||
    (input.name.endsWith('.csv')
      ? 'text/csv'
      : input.name.endsWith('.json')
        ? 'application/json'
        : 'text/plain');
  let payload: { content?: string; dataBase64?: string; bytes: number };
  let parsed: unknown = null;
  if (input.dataBase64 !== undefined) {
    if (!imageMimeTypes.some((value) => value === mimeType))
      throw fail('INVALID_IMAGE', '仅支持PNG/JPEG/WebP/GIF图片。');
    if (input.dataBase64.length > Math.ceil(limits.imageBytes / 3) * 4)
      throw fail('FILE_TOO_LARGE', '图片大小超过配置限制。', 413);
    const decoded = decodeImageBytes(input.dataBase64, mimeType, limits.imageBytes);
    if (!decoded) throw fail('INVALID_IMAGE', '图片类型、base64编码或文件内容不一致。');
    const bytes = Buffer.from(decoded);
    payload = { dataBase64: bytes.toString('base64'), bytes: bytes.length };
  } else {
    if (
      typeof input.content !== 'string' ||
      Buffer.byteLength(input.content) > limits.textFileBytes
    )
      throw fail('FILE_TOO_LARGE', '文本文件无效或超过配置限制。', 413);
    if (
      ![
        'text/csv',
        'application/json',
        'text/plain',
        'text/markdown',
        'application/x-ndjson',
      ].includes(mimeType)
    ) {
      throw fail('UNSUPPORTED_FILE', '当前支持CSV、JSON、JSONL、文本、Markdown和图片。');
    }
    if (mimeType === 'text/csv') parsed = parseCsv(input.content, fail);
    if (mimeType === 'application/json') {
      try {
        parsed = z.json().parse(parseWireJson(input.content));
      } catch {
        throw fail('INVALID_JSON', 'JSON文件解析失败。');
      }
    }
    if (mimeType === 'application/x-ndjson') {
      try {
        for (const line of input.content.split(/\r?\n/).filter((value) => value.trim()))
          z.json().parse(parseWireJson(line));
      } catch {
        throw fail('INVALID_JSON', 'JSONL条目解析失败。');
      }
    }
    payload = { content: input.content, bytes: Buffer.byteLength(input.content) };
  }
  const checksum = createHash('sha256')
    .update(payload.content ?? payload.dataBase64 ?? '')
    .digest('hex');
  return {
    name: input.name,
    mimeType,
    ...payload,
    parsed,
    checksum,
    createdAt: new Date().toISOString(),
  };
}

export function createFileService(input: {
  store: FileStore;
  limits: FileLimits;
  fail: FileErrorFactory;
}): FileAdapter {
  const parse = <T>(schema: z.ZodType<T>, value: unknown, code: string): T => {
    const result = schema.safeParse(value);
    if (!result.success) throw input.fail(code, '文件参数或持久记录结构无效。');
    return result.data;
  };
  const file = (value: unknown): FileRecord => {
    const parsed = parse(fileSchema, value, 'FILE_RECORD_INVALID');
    return { ...parsed, parsed: parsed.parsed };
  };
  const service = new FileService({
    records: {
      require: (id) => file(input.store.require('file', id)),
      list: (limit) => input.store.list('file', { limit }).map(file),
      save: (id, value) => file(input.store.put('file', id, value, 0)),
    },
    chats: {
      read: (id) => parse(chatSchema, input.store.require('chat', id), 'CHAT_RECORD_INVALID'),
    },
    prepare: (args) => prepareFile(args, input.limits, input.fail),
    newId: randomUUID,
    fail: input.fail,
    listLimit: input.limits.listLimit ?? 200,
  });
  return Object.freeze({
    import: (args: unknown) => service.import(parse(fileImportSchema, args, 'INVALID_INPUT')),
    importDocument: (
      args: unknown,
      readPdf: (input: { dataBase64: string }, signal?: AbortSignal) => Promise<PdfExtraction>,
      signal?: AbortSignal,
    ) => {
      const request = parse(fileImportSchema, args, 'INVALID_INPUT');
      if (request.mimeType !== 'application/pdf') {
        signal?.throwIfAborted();
        return Promise.resolve(service.import(request));
      }
      return service.importDocument(
        request,
        async (document, abort) => {
          if (!document.name || document.name.length > 160 || /[\\/\x00]/.test(document.name))
            throw input.fail('INVALID_NAME', '文件名不能包含路径。');
          if (document.content !== undefined || document.dataBase64 === undefined)
            throw input.fail('PDF_INPUT_INVALID', 'PDF须提供原始文件，不能用文本代替。');
          const encoded = PdfParseRequestSchema.safeParse({ dataBase64: document.dataBase64 });
          if (!encoded.success)
            throw input.fail(
              'FILE_TOO_LARGE',
              `PDF文件最大${PDF_MAX_BYTES / 1024 / 1024} MiB。`,
              413,
            );
          const bytes = decodePdfBytes(encoded.data.dataBase64);
          if (!bytes) throw input.fail('PDF_INVALID', 'PDF文件头、编码或内容无效。');
          let pdf: PdfExtraction;
          try {
            pdf = PdfExtractionSchema.parse(await readPdf(encoded.data, abort));
          } catch (error) {
            abort?.throwIfAborted();
            const code =
              error &&
              typeof error === 'object' &&
              'code' in error &&
              typeof error.code === 'string'
                ? error.code
                : 'PDF_INVALID';
            const messages: Record<string, string> = {
              PDF_PASSWORD_REQUIRED: 'PDF已加密，请解密后重新导入；不会保存文档密码。',
              PDF_INVALID: 'PDF损坏或无法解析；没有保存部分结果。',
              PDF_TOO_MANY_PAGES: 'PDF最多200页，请拆分后导入。',
              PDF_TEXT_TOO_LARGE: 'PDF提取文本超过1 MiB，请拆分后导入。',
              PDF_TIMEOUT: 'PDF解析超时，请拆分或检查文件。',
              PDF_BUSY: '已有PDF正在解析，请稍后重试。',
              PDF_SANDBOX_UNAVAILABLE: '当前平台未提供已验证的PDF隔离解析环境。',
              PDF_PARSER_FAILED: 'PDF解析进程失败；没有保存部分结果。',
            };
            throw input.fail(
              messages[code] ? code : 'PDF_INVALID',
              messages[code] ?? messages.PDF_INVALID ?? 'PDF解析失败。',
              code === 'PDF_BUSY' ? 429 : code === 'PDF_TIMEOUT' ? 504 : 400,
            );
          }
          const content = pdf.pages
            .map(
              (page) =>
                `[PDF page ${page.number}/${pdf.pageCount}]\n${page.text || '[未提取到文本；可能需要OCR]'}`,
            )
            .join('\n\n');
          if (Buffer.byteLength(content) > input.limits.textFileBytes)
            throw input.fail('PDF_TEXT_TOO_LARGE', '提取文本（含页码）超过已配置文本上限。', 413);
          return {
            name: document.name,
            mimeType: 'application/pdf',
            dataBase64: document.dataBase64,
            bytes: bytes.length,
            content,
            parsed: null,
            pdf,
            checksum: createHash('sha256').update(bytes).digest('hex'),
            createdAt: new Date().toISOString(),
          };
        },
        signal,
      );
    },
    list: () => service.list(),
    get: (id: unknown) => service.get(parse(fileIdSchema, id, 'INVALID_INPUT')),
    inspectEvents: (id: unknown) => service.inspectEvents(parse(fileIdSchema, id, 'INVALID_INPUT')),
    saveReport: (args: unknown) =>
      service.saveReport(parse(reportSaveSchema, args, 'INVALID_INPUT')),
    exportChat: (id: unknown) => service.exportChat(parse(fileIdSchema, id, 'INVALID_INPUT')),
  });
}

export type FileAdapter = Readonly<{
  import: (args: unknown) => FileRecord;
  importDocument: (
    args: unknown,
    readPdf: (input: { dataBase64: string }, signal?: AbortSignal) => Promise<PdfExtraction>,
    signal?: AbortSignal,
  ) => Promise<FileRecord>;
  list: () => Omit<FileRecord, 'content' | 'dataBase64' | 'parsed' | 'pdf'>[];
  get: (id: unknown) => FileRecord;
  inspectEvents: (id: unknown) => EventInspection & { fileId: string; checksum: string };
  saveReport: (args: unknown) => FileRecord;
  exportChat: (id: unknown) => FileRecord;
}>;
