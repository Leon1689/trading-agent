import { UiInputError } from '../../shared/input-error.ts';
import { z } from 'zod';
const rowSchema = z.strictObject({
  date: z.iso.date(),
  symbol: z.string().regex(/^[A-Z0-9.\-]{1,24}$/),
  adjustedClose: z.number().finite().min(1e-8).max(1e9),
});

/** Deliberately limited three-column input, not a permissive spreadsheet importer. */
export function parseBacktestSeries(
  text: string,
): Record<string, Array<{ date: string; adjustedClose: number }>> {
  if (new TextEncoder().encode(text).byteLength > 128 * 1024)
    throw new UiInputError('序列文本最大128 KiB。');
  const lines = text.trim().split(/\r?\n/);
  if (lines.shift()?.trim() !== 'date,symbol,adjustedClose')
    throw new UiInputError('第一行须为date,symbol,adjustedClose；只支持这三列，不接受引号或公式。');
  if (!lines.length || lines.length > 5000) throw new UiInputError('请提供1到5000行观察值。');
  const series: Record<string, Array<{ date: string; adjustedClose: number }>> = {};
  for (const [index, line] of lines.entries()) {
    const cells = line.split(',').map((cell) => cell.trim());
    const [date, symbol, price] = cells;
    if (cells.length !== 3 || !price || !/^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(price))
      throw new UiInputError('第{row}行须为日期、代码、正复权价格；不接受空值或公式。', {
        row: index + 2,
      });
    const parsed = rowSchema.safeParse({
      date,
      symbol: symbol?.toUpperCase(),
      adjustedClose: Number(price),
    });
    if (!parsed.success)
      throw new UiInputError('第{row}行日期、代码或复权价格无效。', { row: index + 2 });
    const row = parsed.data;
    const points = series[row.symbol] ?? [];
    const previous = points.at(-1);
    if (previous && previous.date >= row.date)
      throw new UiInputError('{symbol}的日期须递增且不可重复，不自动排序或合并。', {
        symbol: row.symbol,
      });
    points.push({ date: row.date, adjustedClose: row.adjustedClose });
    series[row.symbol] = points;
  }
  if (Object.keys(series).length > 30) throw new UiInputError('最多30个标的（含基准）。');
  return series;
}
