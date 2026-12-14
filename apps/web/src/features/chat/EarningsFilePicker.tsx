import { useState, useEffect, useRef, type ReactNode } from 'react';
import { z } from 'zod';
import { useI18n } from '../../shared/i18n.tsx';
import { ErrorNotice } from '../../shared/ui.tsx';
import type { ApiClient } from '../../shared/api.ts';
const summaries = z.array(
  z.object({ id: z.string().min(1), name: z.string(), mimeType: z.string() }),
);
const example = {
  version: 1,
  source: 'Example',
  sourceUrl: 'https://example.com/earnings',
  asOf: '2026-11-12T12:00:00Z',
  coverage: {
    from: '2026-11-01',
    to: '2026-11-30',
    symbols: ['AAA'],
    dateBasis: 'SOURCE_DATE',
    complete: true,
    recordCount: 1,
    nextPage: null,
  },
  rows: [
    {
      symbol: 'AAA',
      date: '2026-11-18',
      reportTime: '16:30',
      timeZone: 'America/New_York',
      isConfirmed: false,
      currency: 'USD',
      epsEstimated: '1.20',
    },
  ],
};
export function EarningsFilePicker({
  client,
  allowed,
  onReset,
}: {
  client: ApiClient;
  allowed: boolean;
  onReset: () => void;
}): ReactNode {
  const t = useI18n();
  const [list, setList] = useState<z.infer<typeof summaries> | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function load(): Promise<void> {
    if (!allowed || request.current) return;
    onReset();
    setBusy(true);
    setError(null);
    setList(null);
    const controller = new AbortController();
    request.current = controller;
    try {
      const files = await client.get('/api/files', summaries, controller.signal);
      if (!controller.signal.aborted)
        setList(files.filter((f) => f.mimeType === 'application/json'));
    } catch (e) {
      if (!controller.signal.aborted) setError(e);
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        request.current = null;
      }
    }
  }
  return (
    <div className="calendar-file-picker">
      <p className="fine-print">
        {t(
          '仅核对资料库中单份 JSON 文件的声明。需单独允许导入资料，明确标的，来源页填 0。不会访问外部行情。',
        )}
      </p>
      <details>
        <summary>{t('查看日历文件格式示例')}</summary>
        <p>
          {t(
            '示例仅用于说明结构。完整范围、记录总数和来源时点必须来自实际资料。最多 100 条，空数组仅可用于确实声明没有记录的范围。',
          )}
        </p>
        <pre>{JSON.stringify(example, null, 2)}</pre>
      </details>
      <button type="button" disabled={busy || !allowed} onClick={() => void load()}>
        {t('读取已导入的日历文件列表')}
      </button>
      <ErrorNotice error={error} />
      {list?.length === 0 && <p>{t('未找到已导入的 JSON 文件。')}</p>}
      <label>
        {t('日历文件')}
        <select name="calendarFileId" defaultValue="" required disabled={!allowed || busy}>
          <option value="" disabled>
            {t('明确选择')}
          </option>
          {list?.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} · {item.id}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
