import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../../shared/i18n.tsx';
import { CashEvidenceInput } from './CashEvidenceInput.tsx';
import type { CashEvidenceInput as Evidence } from '../../../../../packages/contracts/src/cash-reconciliation.ts';

export function CashEvidenceGroup({
  disabled,
  onChange,
}: {
  disabled: boolean;
  onChange(value: Evidence[] | null): void;
}): ReactNode {
  const t = useI18n();
  const [ids, setIds] = useState([0]);
  const next = useRef(1);
  const values = useRef(new Map<number, Evidence[] | null>([[0, []]]));
  function update(): void {
    const entries = [...values.current.values()];
    onChange(
      entries.some((value) => value === null) ? null : entries.flatMap((value) => value ?? []),
    );
  }
  return (
    <section>
      {ids.map((id) => (
        <div key={id}>
          <CashEvidenceInput
            disabled={disabled}
            onChange={(value) => {
              values.current.set(id, value);
              update();
            }}
          />
          {ids.length > 1 && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                values.current.delete(id);
                setIds(ids.filter((other) => other !== id));
                update();
              }}
            >
              {t('移除此币种')}
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        disabled={disabled || ids.length >= 20}
        onClick={() => {
          const id = next.current++;
          values.current.set(id, []);
          setIds([...ids, id]);
        }}
      >
        {t('增加现金币种')}
      </button>
    </section>
  );
}
