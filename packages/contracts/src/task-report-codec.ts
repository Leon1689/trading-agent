import { parseWireJson } from './wire-json.ts';
import { TaskResultSchema } from './trading-tasks.ts';
import type { TaskResult } from './trading-tasks.ts';
import { TaskReportFormatSchema } from './task-report.ts';
import type { TaskReportFormat, TaskReportArtifact } from './task-report.ts';
const MAX_CHARACTERS = 1_000_000;
const MARKDOWN_HEADER =
  '# trading agent task report\n\nPrivate research export. Sources, units, missing data and original timestamps remain in the record. This file is not an execution instruction.\n\n';
const fields = new Set([
  'task',
  'taskId',
  'generatedAt',
  'status',
  'data',
  'sources',
  'missing',
  'warnings',
  'nextActions',
  'effects',
  'submitted',
  'delivery',
]);
function fail(message: string): never {
  throw new Error(`任务报告无效：${message}`);
}
/** A bounded JSON tree, before schema parsing or serialization can hide unsupported values. */
function canonical(value: unknown): string {
  let nodes = 0;
  const ancestors = new Set<object>();
  const visit = (item: unknown, depth: number): unknown => {
    if (++nodes > 100_000 || depth > 64) fail('报告结构超过可核对范围。');
    if (item === null || typeof item === 'boolean' || typeof item === 'string') return item;
    if (typeof item === 'number') {
      if (!Number.isFinite(item) || Object.is(item, -0)) fail('报告含不可无损导出的数值。');
      return item;
    }
    if (typeof item !== 'object' || ancestors.has(item)) fail('报告必须是无循环的JSON资料。');
    const proto = Object.getPrototypeOf(item);
    if (!Array.isArray(item) && proto !== Object.prototype && proto !== null)
      fail('不支持的报告对象。');
    ancestors.add(item);
    for (const key of Object.keys(item)) {
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      if (descriptor?.get || descriptor?.set) fail('报告不能包含可执行属性。');
    }
    const out = Array.isArray(item)
      ? Array.from(item, (entry) => visit(entry, depth + 1))
      : Object.fromEntries(
          Object.entries(item)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([key, entry]) => [key, visit(entry, depth + 1)]),
        );
    ancestors.delete(item);
    return out;
  };
  const result = JSON.stringify(visit(value, 0));
  if (result.length > MAX_CHARACTERS) fail('报告内容过大；请缩小研究范围后导出。');
  return result;
}
function checked(value: unknown): TaskResult {
  const original = canonical(value);
  const parsed = TaskResultSchema.parse(value);
  if (canonical(parsed) !== original) fail('报告含当前契约未识别的字段，不能静默丢弃。');
  return parsed;
}
const csvCell = (value: string): string => '"' + value.replaceAll('"', '""') + '"';
export function readTaskReport(content: string, rawFormat: unknown): TaskResult {
  const format = TaskReportFormatSchema.parse(rawFormat);
  if (!content || content.length > MAX_CHARACTERS * 2) fail('报告为空或超过可核对大小。');
  let value: unknown;
  if (format === 'JSON') value = parseWireJson(content);
  else if (format === 'CSV') {
    // Our CSV contract encodes every value as compact JSON, so embedded newlines stay escaped.
    const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);
    if (lines.at(-1) === '') lines.pop();
    if (lines.shift() !== '"field","json_value"') fail('CSV表头不符合任务报告格式。');
    const rows = lines.map((line) => {
      const match = /^"((?:[^"]|"")*)","((?:[^"]|"")*)"$/.exec(line);
      if (!match) fail('CSV不是本应用导出的任务记录。');
      return {
        field: (match[1] ?? '').replaceAll('""', '"'),
        json_value: (match[2] ?? '').replaceAll('""', '"'),
      };
    });
    const seen = new Set<string>();
    const entries = rows.map((row) => {
      const keys = Object.keys(row);
      if (keys.length !== 2 || !keys.includes('field') || !keys.includes('json_value'))
        fail('CSV字段不符合任务报告格式。');
      const field = row.field ?? '';
      if (!fields.has(field) || seen.has(field)) fail('CSV任务字段重复或未知。');
      seen.add(field);
      return [field, parseWireJson(row.json_value ?? '')] as const;
    });
    value = Object.fromEntries(entries);
  } else {
    if (!content.startsWith(MARKDOWN_HEADER)) fail('Markdown不是可回读的任务报告。');
    const start = MARKDOWN_HEADER.length;
    const end = content.indexOf('\n', start);
    const opening = content.slice(start, end);
    if (!/^`{3,}json$/.test(opening)) fail('Markdown报告边界无效。');
    const fence = opening.slice(0, -4);
    const closing = '\n' + fence + '\n';
    if (!content.endsWith(closing)) fail('Markdown报告不完整或已改变边界。');
    value = parseWireJson(content.slice(end + 1, -closing.length));
  }
  return checked(value);
}
export function sameTaskReport(left: unknown, right: unknown): boolean {
  return canonical(checked(left)) === canonical(checked(right));
}
/** Exports exactly the authorized current result, never a new fetch, order or public share. */
export function exportTaskReport(value: unknown, rawFormat: unknown): TaskReportArtifact {
  const format: TaskReportFormat = TaskReportFormatSchema.parse(rawFormat);
  const result = checked(value);
  const json = JSON.stringify(result, null, 2);
  let content: string;
  if (format === 'JSON') content = json + '\n';
  else if (format === 'CSV') {
    // JSON string cells start with a quote, not spreadsheet formula prefixes; no value is coerced.
    content =
      [
        '"field","json_value"',
        ...Object.entries(result).map(([key, item]) =>
          [csvCell(key), csvCell(JSON.stringify(item))].join(','),
        ),
      ].join('\r\n') + '\r\n';
  } else {
    let fenceLength = 3;
    for (const match of json.matchAll(/`+/g))
      fenceLength = Math.max(fenceLength, match[0].length + 1);
    const fence = '`'.repeat(fenceLength);
    content = MARKDOWN_HEADER + fence + 'json\n' + json + '\n' + fence + '\n';
  }
  if (!sameTaskReport(result, readTaskReport(content, format))) fail('导出回读与当前报告不一致。');
  const extension = { JSON: 'json', CSV: 'csv', MARKDOWN: 'md' }[format];
  return {
    format,
    name: `${result.task}-${result.taskId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 100) || 'report'}.${extension}`,
    mimeType: {
      JSON: 'application/json',
      CSV: 'text/csv;charset=utf-8',
      MARKDOWN: 'text/markdown;charset=utf-8',
    }[format],
    content,
  };
}
