export interface ChartColumn {
  key: string;
  label: string;
  unit: string;
}
export interface ChartRow {
  x: string;
  values: Record<string, number | null>;
  annotations?: Record<string, string>;
}

/** Empty or unparseable provider values remain gaps, never zero. */
export function chartNumber(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim()))
    return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
export function selectChartRows(rows: ChartRow[], from: string, to: string): ChartRow[] {
  return rows.filter((row) => (!from || row.x >= from) && (!to || row.x <= to));
}
export function chartSegments(
  rows: ChartRow[],
  key: string,
): { paths: string[]; min: number | null; max: number | null; observations: number } {
  const values = rows.map((row) => row.values[key] ?? null);
  const known = values.filter((value): value is number => value !== null && Number.isFinite(value));
  if (!known.length) return { paths: [], min: null, max: null, observations: 0 };
  const min = known.reduce((a, b) => Math.min(a, b));
  const max = known.reduce((a, b) => Math.max(a, b));
  const scale = Math.max(Math.abs(min), Math.abs(max), 1);
  const low = min / scale;
  const span = max / scale - low || 1;
  const paths: string[] = [];
  let current = '';
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (value == null || !Number.isFinite(value)) {
      if (current) paths.push(current);
      current = '';
      continue;
    }
    const x = 20 + (i / Math.max(1, values.length - 1)) * 560;
    const y = max === min ? 90 : 155 - ((value / scale - low) / span) * 130;
    current += `${current ? ' L' : 'M'}${x},${y}`;
  }
  if (current) paths.push(current);
  return { paths, min, max, observations: known.length };
}
function csvCell(value: string): string {
  // Formula injection is neutralized only in the downloadable text cell.
  const safe = /^[=+@\-\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}
export function chartCsv(
  rows: ChartRow[],
  columns: ChartColumn[],
  annotations: { key: string; label: string }[] = [],
): string {
  return (
    '\ufeff' +
    [
      [
        '时点',
        ...columns.map((column) => `${column.label} (${column.unit})`),
        ...annotations.map((column) => column.label),
      ]
        .map(csvCell)
        .join(','),
      ...rows.map((row) =>
        [
          csvCell(row.x),
          ...columns.map((column) => {
            const value = row.values[column.key];
            return value == null || !Number.isFinite(value) ? '' : String(value);
          }),
          ...annotations.map((column) => csvCell(row.annotations?.[column.key] ?? '未提供')),
        ].join(','),
      ),
    ].join('\r\n')
  );
}
