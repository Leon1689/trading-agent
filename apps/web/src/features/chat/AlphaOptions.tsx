import { useState } from 'react';
import type { ReactNode } from 'react';
import type { ApiClient } from '../../shared/api.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { DailyOptionsForm } from './DailyOptionsForm.tsx';
export function AlphaOptions({
  client,
  allowed,
  compute,
}: {
  client: ApiClient;
  allowed: boolean;
  compute: boolean;
}): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <section className="daily-workspace alpha-options" aria-label={t('美股历史期权链')}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t('美股历史期权链')} · Alpha Vantage
      </button>
      {open &&
        (allowed ? (
          <DailyOptionsForm
            client={client}
            source="alphaOptions"
            compute={compute}
            key={String(compute)}
          />
        ) : (
          <p role="status">{t('请先允许行情数据。')}</p>
        ))}
    </section>
  );
}
