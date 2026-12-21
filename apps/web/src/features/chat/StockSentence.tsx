import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../../shared/i18n.tsx';
import { parseStockSentence } from './stock-sentence.ts';

export function StockSentence({
  accountId,
  busy,
}: {
  accountId: string;
  busy: boolean;
}): ReactNode {
  const t = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [line, setLine] = useState('');
  const [failed, setFailed] = useState(false);
  function apply(form: HTMLFormElement | null): void {
    const terms = parseStockSentence(line);
    if (!form || !terms || busy || !dialog.current?.open) {
      setFailed(true);
      return;
    }
    const current = new FormData(form);
    if (
      current.get('accountId') !== accountId ||
      current.get('assetClass') !== 'STOCK' ||
      current.get('session') !== 'REGULAR' ||
      current.get('currency') !== 'USD'
    ) {
      setFailed(true);
      return;
    }
    // The manual form is uncontrolled. Validate all destination fields before replacing any of them.
    const updates: [HTMLInputElement | HTMLSelectElement, string][] = [];
    for (const [name, value] of Object.entries(terms)) {
      const field = form.elements.namedItem(name);
      if (
        !(field instanceof HTMLInputElement || field instanceof HTMLSelectElement) ||
        (field instanceof HTMLSelectElement &&
          !Array.from(field.options).some((o) => o.value === value))
      ) {
        setFailed(true);
        return;
      }
      updates.push([field, value]);
    }
    for (const [field, value] of updates) field.value = value;
    dialog.current.close();
    const symbol = form.elements.namedItem('symbol');
    if (symbol instanceof HTMLInputElement) symbol.focus();
  }
  return (
    <>
      <div className="actions">
        <button
          type="button"
          disabled={busy}
          aria-haspopup="dialog"
          onClick={() => dialog.current?.showModal()}
        >
          {t('用一句话填写股票条件')}
        </button>
      </div>
      <dialog
        ref={dialog}
        className="stock-sentence"
        aria-label={t('用一句话填写股票条件')}
        onClose={() => {
          setLine('');
          setFailed(false);
        }}
      >
        <h3>{t('用一句话填写股票条件')}</h3>
        <p>{t('限常规时段的美元股票。请写明买入开仓或卖出平仓、代码、股数、限价和有效期。')}</p>
        <label>
          {t('股票限价条件')}
          <textarea
            rows={3}
            value={line}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              setLine(e.target.value);
              setFailed(false);
            }}
            placeholder={t('买入开仓 TEST 1 股，限价 10.25 美元，DAY')}
          />
        </label>
        <p className="fine-print">
          {t(
            '示例仅供参考。可用 DAY 或 GTC。仅在本页填表，替换原条件并清空合约编号。不会保存草案或提交订单。',
          )}
        </p>
        {failed && (
          <p role="alert" className="notice">
            {t('未填入。请核对所选模拟账户，按示例写一条完整指令，或返回手动填写。')}
          </p>
        )}
        <div className="actions">
          <button type="button" onClick={() => dialog.current?.close()}>
            {t('取消')}
          </button>
          <button
            type="button"
            className="primary"
            disabled={busy || !line.trim()}
            onClick={(e) => apply(e.currentTarget.form)}
          >
            {t('填入表单并核对')}
          </button>
        </div>
      </dialog>
    </>
  );
}
