import { useState } from 'react';
import type { ReactNode } from 'react';
import type { ApiClient } from '../../shared/api.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { DailyOptionsForm } from './DailyOptionsForm.tsx';
export function TaifexOptions({
  client,
  allowed,
}: {
  client: ApiClient;
  allowed: boolean;
}): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <section className="daily-workspace taifex-options" aria-label={t('公开期权日表')}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t('公开期权日表')} · TAIFEX
      </button>
      {open &&
        (allowed ? (
          <DailyOptionsForm client={client} source="taifex" compute={false} />
        ) : (
          <p role="status">{t('请先允许行情数据。')}</p>
        ))}
    </section>
  );
}
