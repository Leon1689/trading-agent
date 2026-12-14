import { readCashMovementCsv } from './cash-csv-input.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CashEvidenceSchema } from '../../../../../packages/contracts/src/cash-reconciliation.ts';
import type { CashEvidenceInput as Evidence } from '../../../../../packages/contracts/src/cash-reconciliation.ts';
import { cashMovementCsvHeader } from '../../../../../packages/contracts/src/cash-movement-csv.ts';
/** One explicitly selected currency per UI report; no data-source request is made by this form. */
export function CashEvidenceInput({
  disabled,
  onChange,
}: {
  disabled: boolean;
  onChange(value: Evidence[] | null): void;
}): ReactNode {
  const t = useI18n();
  const [enabled, setEnabled] = useState(false);
  const [values, setValues] = useState({
    currency: '',
    balance: '',
    asOf: '',
    sourceRef: '',
    declaredComplete: false,
  });
  const latest = useRef(values);
  latest.current = values;
  const [events, setEvents] = useState<Evidence['events'] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [filename, setFilename] = useState('');
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  function publish(next = values, rows = events, active = enabled): void {
    if (!active) {
      onChange([]);
      return;
    }
    const result = CashEvidenceSchema.safeParse({
      currency: next.currency.toUpperCase(),
      opening: { balance: next.balance, asOf: next.asOf, sourceRef: next.sourceRef },
      basis: 'SEPARATELY_BOOKED_NET_CASH_MOVEMENTS',
      declaredComplete: next.declaredComplete,
      events: rows,
    });
    onChange(result.success ? [result.data] : null);
  }
  async function read(file: File | undefined): Promise<void> {
    const token = ++generation.current;
    setEvents(null);
    setFilename('');
    setError(null);
    onChange(null);
    try {
      if (!file || !file.size || file.size > 2_097_152)
        throw new UiInputError('请选择非空且不超过2 MiB的UTF-8 CSV。');
      const content = await file.arrayBuffer();
      if (token !== generation.current) return;
      const rows = readCashMovementCsv(content);
      setEvents(rows);
      setFilename(file.name);
      publish(latest.current, rows);
    } catch (failure) {
      if (token === generation.current) setError(failure);
    }
  }
  function downloadTemplate(): void {
    const url = URL.createObjectURL(
      new Blob([cashMovementCsvHeader], { type: 'text/csv;charset=utf-8' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'cash-movements-header.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  }
  return (
    <fieldset disabled={disabled} aria-label={t('可选单币种现金核对')}>
      <legend>{t('可选：单币种现金核对')}</legend>
      <label className="check">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => {
            const active = event.target.checked;
            generation.current++;
            setEnabled(active);
            setEvents(null);
            setFilename('');
            setError(null);
            publish(values, null, active);
          }}
        />
        {t('同时核对一项现金币种；期初余额与逐笔已入账净现金流由我提供')}
      </label>
      {enabled && (
        <>
          <p>
            {t(
              '这是账户现金，不是Wheel期初净权利金、券商税务成本或可下单额度。每条CSV必须是独立已入账的净现金变动；不要再次加上已包含在净额内的费用，也不要把预期成交款作为现金。',
            )}
          </p>
          <div className="form-grid">
            {(
              [
                ['currency', '现金币种（不做FX换算）'],
                ['balance', '期初现金余额（可负，最多8位小数）'],
                ['asOf', '期初时点 ISO（明确时区，最多毫秒）'],
                ['sourceRef', '期初余额来源记录'],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                {t(label)}
                <input
                  aria-label={t(label)}
                  value={values[key]}
                  required
                  onChange={(event) => {
                    const next = { ...values, [key]: event.target.value };
                    latest.current = next;
                    setValues(next);
                    publish(next);
                  }}
                />
              </label>
            ))}
          </div>
          <p>
            {t(
              '核对范围为期初时点之后、选定快照该币种现金时点之前及当时。快照时点或现金口径未知时列为未决；不会用获取时间代替。',
            )}
          </p>
          <button type="button" onClick={downloadTemplate}>
            {t('下载现金流CSV表头')}
          </button>
          <label>
            {t('选择本人核对的现金流 CSV')}
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => {
                void read(event.target.files?.[0]);
              }}
            />
          </label>
          <p>
            {t(
              '列：eventId、accountId、currency、at、netAmount、kind、sourceRef。类别：TRADE / DEPOSIT / WITHDRAWAL / DIVIDEND / INTEREST / FEE / TAX / FX_LEG / CORPORATE_ACTION / OTHER；FX仅核对分别已入账的币种腿，不计算汇率。最多2000行；无现金流时明确选择只有表头的文件。',
            )}
          </p>
          <ErrorNotice error={error} />
          {events && (
            <p role="status">
              {t('已读取')}
              {filename}：{events.length}
              {t('条；账户')}{' '}
              {Array.from(new Set(events.map((row) => row.accountId))).join('、') || t('无事件')}
              {t('；币种')}{' '}
              {Array.from(new Set(events.map((row) => row.currency))).join('、') || t('无事件')}
              {t('。相同ID且一致只计一次，冲突保留为未决。')}
            </p>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={values.declaredComplete}
              onChange={(event) => {
                const next = { ...values, declaredComplete: event.target.checked };
                latest.current = next;
                setValues(next);
                publish(next);
              }}
            />
            {t('我声明已提供该账户/币种区间内全部独立入账现金流；这不是系统核实的完整历史')}
          </label>
          <p>
            {t(
              '未勾选仍可生成计算报告，但不会显示为完整范围匹配。输入或文件不完整时请补齐后生成报告。',
            )}
          </p>
        </>
      )}
    </fieldset>
  );
}
