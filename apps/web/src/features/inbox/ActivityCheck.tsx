import { useEffect, useState, useRef, type ReactNode } from 'react';
import {
  PaperHistoryViewSchema,
  type PaperHistoryResult,
} from '../../../../../packages/contracts/src/ibkr-history.ts';
import type { ApiClient } from '../../shared/api.ts';
import { useI18n, useLanguageLocale, useDisplayTimeZone } from '../../shared/i18n.tsx';
import { ErrorNotice } from '../../shared/ui.tsx';

function HistoryResult({ result }: { result: PaperHistoryResult }): ReactNode {
  const t = useI18n();
  const locale = useLanguageLocale();
  const timeZone = useDisplayTimeZone();
  const format = (value: string, withDate: boolean): string =>
    new Date(value).toLocaleString(locale, {
      timeZone,
      ...(withDate ? ({ year: 'numeric', month: 'short', day: 'numeric' } as const) : {}),
      hourCycle: 'h23',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short',
    });
  const instant = (v: string): ReactNode => <time dateTime={v}>{format(v, true)}</time>;
  const retry = (v: string): ReactNode => {
    const day = new Intl.DateTimeFormat(locale, { timeZone, dateStyle: 'short' });
    const withDate = day.format(new Date(v)) !== day.format(new Date(result.checkedAt));
    const time = format(v, withDate);
    return <p className="fine-print">{t('请在 {time} 后手动复查。', { time })}</p>;
  };
  if (result.state === 'COOLDOWN') return retry(result.nextAt);
  if (result.state === 'NOT_VERIFIED') {
    const fields = {
      rc: t('返回码'),
      includesRealTime: t('实时标记'),
      transactions: t('交易清单'),
    };
    const errors = {
      SERVICE: t('历史服务暂不可用。'),
      HEADER: result.missing
        ? t('缺少{fields}，原单仍待核实。', {
            fields: new Intl.ListFormat(locale, { type: 'conjunction' }).format(
              result.missing.map((key) => fields[key]),
            ),
          })
        : t('历史回报未通过校验，原单仍待核实。'),
      WINDOW: t('历史时间范围未核实。'),
      ITEMS: t('交易明细缺失或格式无法核实。'),
      SHAPE: t('活动记录无法核实，原单仍未决。'),
      SCOPE: t('历史记录的账户或合约等字段未核实。'),
      DIRECTION: t('交易类型或数量方向不明确。'),
    };
    return (
      <>
        <p>
          {result.httpStatus !== undefined && <span>HTTP {result.httpStatus} · </span>}
          {errors[result.reason]}
        </p>
        {result.nextAt && retry(result.nextAt)}
      </>
    );
  }
  return (
    <>
      <p>
        {result.state === 'EMPTY'
          ? t('该时段没有活动记录，原单仍待核实。')
          : result.state === 'SAME_DIRECTION'
            ? t('同合约有同方向交易，无法确认来自本单。')
            : t('仅查到其他方向交易，原单仍待核实。')}
      </p>
      <p className="fine-print">
        IBKR PAPER · {instant(result.from)} – {instant(result.to)}{' '}
        {!result.includesRealTime && <>· {t('未含实时数据')}</>}
      </p>
    </>
  );
}
export function ActivityCheck({
  client,
  id,
  revision,
  accountId,
  selectionRevision,
  disabled,
}: {
  client: ApiClient;
  id: string;
  revision: number;
  accountId: string;
  selectionRevision: number;
  disabled: boolean;
}): ReactNode {
  const t = useI18n();
  const flight = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<PaperHistoryResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => () => flight.current?.abort(), []);
  const stop = (): void => {
    flight.current?.abort();
    flight.current = null;
    setPending(false);
  };
  async function read(): Promise<void> {
    if (flight.current || disabled) return;
    const controller = new AbortController();
    flight.current = controller;
    setError(null);
    setPending(true);
    setResult(null);
    try {
      const data = await client.write(
        '/api/human/orders/' + encodeURIComponent(id) + '/history',
        {
          revision,
          selection: { accountId, revision: selectionRevision },
          consent: 'READ_SEVEN_DAY_ACTIVITY_FOR_THIS_STOCK',
        },
        PaperHistoryViewSchema.refine(
          (v) =>
            v.id === id && v.revision === revision && v.selectionRevision === selectionRevision,
        ),
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) setResult(data.observation);
    } catch (e) {
      if (!controller.signal.aborted) setError(e);
    } finally {
      if (flight.current === controller) {
        flight.current = null;
        setPending(false);
      }
    }
  }
  return (
    <div className="paper-activity-check">
      {pending ? (
        <>
          <span role="status">{t('正在核对活动记录')}</span>{' '}
          <button type="button" onClick={stop}>
            {t('停止查询')}
          </button>
        </>
      ) : (
        <button type="button" disabled={disabled} onClick={() => void read()}>
          {t('只读核对近 7 天活动')}
        </button>
      )}
      {result && (
        <div role="status">
          <HistoryResult result={result} />
        </div>
      )}
      <ErrorNotice error={error} />
    </div>
  );
}
