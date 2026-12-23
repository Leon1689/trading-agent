import { useState, useRef, useEffect, type ReactNode } from 'react';
import type { Order } from '../../shared/models.ts';
import { readPaperCsv } from '../../shared/paper-csv.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { executionTemplate, orderFileClue, type FileClue } from './paper-order-file.ts';

export function OrderFileReview({
  order,
  accountId,
  disabled,
}: {
  order: Order;
  accountId: string;
  disabled: boolean;
}): ReactNode {
  const t = useI18n();
  const task = useRef<AbortController | null>(null);
  const [result, setResult] = useState<FileClue | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => task.current?.abort(), []);
  function clear(): void {
    task.current?.abort();
    task.current = null;
    setResult(null);
    setBusy(false);
    setFailed(false);
  }
  async function review(file: File): Promise<void> {
    clear();
    const controller = new AbortController();
    task.current = controller;
    setBusy(true);
    try {
      const csv = await readPaperCsv(file, controller.signal);
      controller.signal.throwIfAborted();
      setResult(orderFileClue(csv, order, accountId, new Date().toISOString().slice(0, 10)));
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (task.current === controller) setBusy(false);
    }
  }
  return (
    <details
      className="paper-close-review"
      data-order-file
      onToggle={(e) => {
        if (!e.currentTarget.open) clear();
      }}
    >
      <summary>{t('用历史报表核对原单')}</summary>
      <p>
        {t(
          '选择同一模拟账户的英文单日 Activity Statement 或按模板整理的逐笔成交 CSV。仅在浏览器中核对，最多 2 MiB。',
        )}
      </p>
      <details>
        <summary>{t('查看逐笔成交模板')}</summary>
        <p className="fine-print">
          {t(
            '单日美元股票成交，日期用 YYYY-MM-DD，买入为正，卖出为负。保留原始委托参考号、成交编号和带符号佣金。',
          )}
        </p>
        <code style={{ overflowWrap: 'anywhere' }}>{executionTemplate}</code>
      </details>
      <label>
        {t('选择原单核对文件')}
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={disabled || busy}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (file) void review(file);
          }}
        />
      </label>
      <div role="status" aria-busy={busy}>
        {busy && <p>{t('正在核对活动记录')}</p>}
        {result && (
          <p>
            {result.date} ·{' '}
            {result.kind === 'REFERENCE'
              ? t('参考号相符 {count} 笔，共 {shares} 股，佣金合计 {fee} USD。', {
                  count: result.count,
                  shares: result.shares,
                  fee: result.commission,
                })
              : result.kind === 'UNLINKED'
                ? t('报表中有同股票同方向交易，无法归到本单。')
                : result.kind === 'NO_TRADES'
                  ? t('报表缺少逐笔交易，无法判断是否成交。')
                  : t('所选报表未找到对应交易，原单仍待核实。')}
          </p>
        )}
      </div>
      {failed && (
        <p role="alert">{t('无法核对，请检查账户、日期、表头、原单条款及重复或更正的成交。')}</p>
      )}
      <p className="fine-print">
        {t('报表仅提供线索，不能确认原单终态。不会修改订单、记账或释放额度。')}
      </p>
      {(busy || failed || result) && (
        <button type="button" onClick={clear}>
          {t('清除本次核对')}
        </button>
      )}
    </details>
  );
}
