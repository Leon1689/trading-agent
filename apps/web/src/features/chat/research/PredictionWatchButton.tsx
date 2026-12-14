import { useI18n } from '../../../shared/i18n.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { ApiClient } from '../../../shared/api.ts';
import {
  PredictionWatchInputSchema,
  WatchlistRecordSchema,
} from '../../../../../../packages/contracts/src/watchlist.ts';
import { ErrorNotice } from '../../../shared/ui.tsx';

export function PredictionWatchButton({
  client,
  value,
}: {
  client: ApiClient;
  value: unknown;
}): ReactNode {
  const t = useI18n();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const input = PredictionWatchInputSchema.safeParse(value);
  if (!input.success)
    return <p className="muted">{t('来源平台、市场ID或标题不完整，暂不能收藏。')}</p>;
  async function save(): Promise<void> {
    if (!input.success) return;
    setBusy(true);
    setError(null);
    try {
      await client.write('/api/watchlist/predictions', input.data, WatchlistRecordSchema);
      setSaved(true);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <button
        type="button"
        disabled={busy || saved}
        onClick={() => {
          void save();
        }}
      >
        {saved ? t('已保存到研究收藏') : busy ? t('正在保存…') : t('收藏此事件')}
      </button>
      <ErrorNotice error={error} />
      <p className="fine-print">{t('收藏仅保存研究引用，不会跟单、下单或创建监控。')}</p>
    </div>
  );
}
