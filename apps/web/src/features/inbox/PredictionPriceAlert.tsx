import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { JsonObjectSchema } from '../../../../../packages/contracts/src/api.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { buildPredictionAlertInput, predictionAlertContext } from './prediction-alert-input.ts';

export function PredictionPriceAlert({
  value,
  client,
}: {
  value: unknown;
  client: ApiClient;
}): ReactNode {
  const t = useI18n();
  const context = predictionAlertContext(value);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  if (!context)
    return <p className="fine-print">{t('事件身份或结果未完整提供，不能配置价格提醒。')}</p>;
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!context || busy || saved) return;
    const form = new FormData(event.currentTarget);
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(null);
    try {
      const input = buildPredictionAlertInput(context, form);
      await client.write(
        '/api/monitoring/alerts',
        input,
        JsonObjectSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) setSaved(true);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <details className="prediction-price-alert">
      <summary>{t('为此预测结果设置价格提醒')}</summary>
      <p>
        {t('{platform} · {id}。只投递本地收件箱，不下注、不签署钱包交易或下单。', {
          platform: context.platform,
          id: context.id,
        })}
      </p>
      <form
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <fieldset disabled={busy || saved}>
          <label>
            {t('提醒名称')}
            <input name="name" required maxLength={300} />
          </label>
          <label>
            {t('结果')}
            <select name="outcome" required defaultValue="">
              <option value="">{t('请明确选择')}</option>
              {context.outcomes.map((item, index) => (
                <option key={index} value={index}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('观察价格')}
            <select name="quote" required defaultValue="">
              <option value="">{t('请明确选择')}</option>
              {context.platform === 'polymarket' && (
                <>
                  <option value="bookBid">{t('盘口最佳买价')}</option>
                  <option value="bookAsk">{t('盘口最佳卖价')}</option>
                </>
              )}
              <option value="price">{t('来源报告成交价')}</option>
              <option value="bid">{t('来源报告买价')}</option>
              <option value="ask">{t('来源报告卖价')}</option>
            </select>
          </label>
          {context.platform === 'polymarket' && (
            <p className="fine-print">
              {t('盘口有独立时点。详情缺少报价时间时，来源报告的价格无法触发提醒。')}
            </p>
          )}
          <label>
            {t('比较方向')}
            <select name="comparator" required defaultValue="">
              <option value="">{t('请明确选择')}</option>
              <option value="gte">{t('达到或高于')}</option>
              <option value="lte">{t('达到或低于')}</option>
            </select>
          </label>
          <label>
            {t('阈值（USD/每1 USD兑付，0至1）')}
            <input name="threshold" inputMode="decimal" required />
          </label>
          <label>
            {t('显示时区（IANA）')}
            <input name="timezone" required placeholder={t('如 Asia/Shanghai，由你选择')} />
          </label>
          <label>
            {t('检查间隔（分钟）')}
            <input name="interval" inputMode="decimal" required />
          </label>
          <label>
            {t('允许数据年龄（分钟）')}
            <input name="maxAge" inputMode="decimal" required />
          </label>
          <label className="check">
            <input name="once" type="checkbox" />
            {t('仅触发一次')}
          </label>
          <p className="fine-print">
            {t(
              '0.6表示0.6USD兑付价格，不是60个百分点；缺少所选价格或来源时点会显示检查失败。间隔按经过时间计数，时区只影响显示，不转换为交易日历。应用退出后暂停检查。',
            )}
          </p>
          <button type="submit">{t('保存预测价格提醒')}</button>
        </fieldset>
        <ErrorNotice error={error} />
        {busy && <p role="status">{t('正在保存本地提醒…')}</p>}
        {saved && (
          <p role="status">
            {t('预测价格提醒已保存。请在收件箱的提醒设置中查看调度状态、立即检查、暂停或恢复。')}
          </p>
        )}
      </form>
    </details>
  );
}
