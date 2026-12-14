import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../../shared/i18n.tsx';
import type { WheelResearchContext } from '../positions/WheelHoldingsBrief.tsx';

export function WheelDeltaFields({ context }: { context?: WheelResearchContext }): ReactNode {
  const t = useI18n();
  const fixed = context?.kind === 'wheel' ? context : null;
  const [ids, setIds] = useState<number[]>([]);
  const nextId = useRef(0);
  const items = fixed ? fixed.legs.map((_, index) => index) : ids;
  return (
    <details open={fixed ? true : undefined}>
      <summary>{t('按合约试算净 Delta')}</summary>
      <p className="fine-print">
        {t(
          '请指定固定快照，填入同币种全部期权的每份 Delta。Call 为 0 到 1，Put 为 −1 到 0。方向和乘数由持仓决定。',
        )}
      </p>
      {items.length > 0 && (
        <label>
          {t('情景币种')}
          <input
            name="deltaCurrency"
            required
            readOnly={!!fixed}
            value={fixed?.currency}
            maxLength={3}
          />
        </label>
      )}
      {items.map((id) => (
        <div className="form-grid" key={id}>
          <label>
            {t('合约 ID')}
            <input
              name="deltaId"
              required
              readOnly={!!fixed}
              value={fixed?.legs[id]?.instrumentId}
            />
          </label>
          <label>
            {t('每份 Delta')} {fixed?.legs[id]?.right}
            <input name="deltaValue" required autoComplete="off" inputMode="text" />
          </label>
          {!fixed && (
            <button
              type="button"
              onClick={() => setIds((values) => values.filter((key) => key !== id))}
            >
              {t('移除合约')}
            </button>
          )}
        </div>
      ))}
      {!fixed && (
        <button
          type="button"
          disabled={ids.length >= 1000}
          onClick={() => {
            const key = nextId.current++;
            setIds((values) => [...values, key]);
          }}
        >
          {t('添加合约 Delta')}
        </button>
      )}
    </details>
  );
}
