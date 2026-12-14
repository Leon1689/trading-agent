import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../../shared/i18n.tsx';

export function StatementLinkInput({ disabled }: { disabled: boolean }): ReactNode {
  const t = useI18n();
  const [ids, setIds] = useState<number[]>([]);
  const next = useRef(0);
  const [confirmed, setConfirmed] = useState(false);
  return (
    <fieldset disabled={disabled}>
      <legend>{t('账本与入账流水关联（可选）')}</legend>
      <p>
        {t(
          '可先生成报告查看账本事件编号。逐笔核对原始记录，每个编号限用一次。无独立成交回执的股票交割可留空成交编号。',
        )}
      </p>
      {ids.map((id) => (
        <div className="form-grid" key={id} onInput={() => setConfirmed(false)}>
          <label>
            {t('账本事件编号')}
            <input required name="ledgerEventId" maxLength={160} />
          </label>
          <label>
            {t('现金流水编号')}
            <input required name="cashEventId" maxLength={160} />
          </label>
          <label>
            {t('原始成交编号')}
            <input name="linkedExecutionId" maxLength={160} />
          </label>
          <label>
            {t('合约ID')}
            <input
              required
              name="linkedInstrumentId"
              inputMode="numeric"
              pattern="[1-9][0-9]{0,14}"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              setConfirmed(false);
              setIds(ids.filter((other) => other !== id));
            }}
          >
            {t('移除关联')}
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={ids.length >= 2000}
        onClick={() => {
          setConfirmed(false);
          setIds([...ids, next.current++]);
        }}
      >
        {t('增加一笔关联')}
      </button>
      {ids.length > 0 && (
        <label className="check">
          <input
            type="checkbox"
            required
            checked={confirmed}
            name="confirmLinks"
            onChange={(event) => setConfirmed(event.target.checked)}
          />
          {t('已核对逐笔对应关系和净额单位。期权数量按张，交割数量按股，现金按美元。')}
        </label>
      )}
    </fieldset>
  );
}
