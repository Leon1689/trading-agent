import type { ReactNode } from 'react';
import type { CalendarDiff, EarningsItem } from '../earnings-observations.ts';
import { useI18n } from '../../../shared/i18n.tsx';
function Observation({ row }: { row: EarningsItem }): ReactNode {
  const t = useI18n();
  const v = row.timing;
  const na = t('未知');
  return (
    <p className="fine-print">
      {row.symbol} · {row.date} · {v?.eventId ?? na} · {v?.period ?? na} ·{' '}
      {v?.raw ?? row.time ?? na} · {v?.zone ?? na} · {v?.instant ?? na} ·{' '}
      {v
        ? {
            ESTIMATED: t('来源预计'),
            CONFIRMED: t('来源确认'),
            UNKNOWN: t('确认状态未知'),
            CONFLICT: t('确认状态冲突'),
          }[v.certainty]
        : na}{' '}
      · {v?.currency ?? na} · {t('来源修订日期/时间')} {row.lastUpdated ?? na}
      <br />
      {t('实际EPS')} {row.epsActual ?? na} · {t('预估EPS')} {row.epsEstimated ?? na} ·{' '}
      {t('实际收入')} {row.revenueActual ?? na} · {t('预估收入')} {row.revenueEstimated ?? na}
    </p>
  );
}
export function EarningsChanges({ value }: { value: CalendarDiff }): ReactNode {
  const t = useI18n();
  const states = {
    UNAVAILABLE: t('有一次读取不可用，无法比较。'),
    REGRESSION: t('来源或获取时点回退，本次不能作为新版。'),
    DIFFERENT: t('日期、来源或版本范围不同，无法比较。'),
    COMPARABLE: value.changes.length
      ? t('本次观察到 {n} 组变化或歧义', { n: value.changes.length })
      : t('本次返回范围未见变化。'),
  };
  const labels = {
    ADDED: t('本次新增'),
    NOT_SEEN: t('本次未见'),
    CHANGED: t('内容有变更'),
    AMBIGUOUS: t('重复或修订回退，待核对'),
  };
  return (
    <section className="earnings-changes" aria-label={t('与上次读取比较')}>
      <h4>{t('与上次读取比较')}</h4>
      <p role="status">{states[value.state]}</p>
      <small>
        {t('上次获取时间')} {value.priorTime ?? t('未知')}
      </small>
      {value.state === 'COMPARABLE' && (
        <p className="fine-print">
          {t('按来源事件编号匹配。缺编号时仅按标的与来源日期比较。本次未见不表示事件已取消。')}
        </p>
      )}
      {value.changes.map((change, i) => (
        <details key={i}>
          <summary>
            {(change.after[0] ?? change.before[0])?.symbol} · {labels[change.kind]} ·{' '}
            {change.before.length} → {change.after.length}
          </summary>
          {change.before.length > 0 && <strong>{t('上次记录')}</strong>}
          {change.before.map((row) => (
            <Observation row={row} key={'a' + row.sourceIndex} />
          ))}
          {change.after.length > 0 && <strong>{t('本次记录')}</strong>}
          {change.after.map((row) => (
            <Observation row={row} key={'b' + row.sourceIndex} />
          ))}
        </details>
      ))}
    </section>
  );
}
