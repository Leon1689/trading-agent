import { useI18n } from '../../shared/i18n.tsx';
import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  TaskResultSchema,
  type TaskResult,
} from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { buildCompoundingInput } from './compounding-input.ts';

export function CompoundingWorkbench({
  client,
  scopes,
  onResult,
}: {
  client: ApiClient;
  scopes: string[];
  onResult: (value: TaskResult) => void;
}): ReactNode {
  const t = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(null);
    setBusy(true);
    try {
      const input = buildCompoundingInput(form);
      input.question = t(
        '按明确本金、利率与现金流重新计算复利，并核对提供的前次结果；展示公式和单位。',
      );
      const result = await client.write(
        '/api/tasks/research_market',
        { input, allowedScopes: scopes },
        TaskResultSchema,
      );
      onResult(result);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="task-workbench">
      <summary data-feature-target="compound">{t('复利与现金流核对')}</summary>
      <p>{t('按固定年利率逐年计算。请明确币种和追加时点，未填写参数不会替你采用投资假设。')}</p>
      <form
        onSubmit={(event) => {
          void submit(event);
        }}
        className="task-form"
        aria-label={t('复利与现金流核对')}
      >
        <fieldset disabled={busy}>
          <legend>{t('明确计算条件')}</legend>
          <div className="form-grid">
            <label>
              {t('币种（如 USD）')}
              <input name="currency" required pattern="[A-Za-z]{3}" maxLength={3} />
            </label>
            <label>
              {t('初始本金')}
              <input name="principal" type="text" inputMode="decimal" required />
            </label>
            <label>
              {t('固定年利率 / 小数（10% 填 0.1）')}
              <input name="annualRate" type="text" inputMode="decimal" required />
            </label>
            <label>
              {t('期限 / 整年')}
              <input name="years" type="text" inputMode="numeric" pattern="[0-9]{1,3}" required />
            </label>
            <label>
              {t('每年追加金额（无追加填 0）')}
              <input name="annualContribution" type="text" inputMode="decimal" required />
            </label>
            <label>
              {t('追加时点')}
              <select name="contributionTiming" required defaultValue="">
                <option value="" disabled>
                  {t('请选择')}
                </option>
                <option value="END_OF_YEAR">{t('年末：先计息，再追加')}</option>
                <option value="START_OF_YEAR">{t('年初：先追加，再计息')}</option>
              </select>
            </label>
            <label>
              {t('前次结果 / 同币种（选填）')}
              <input name="priorResult" type="text" inputMode="decimal" />
            </label>
          </div>
          <button type="submit" disabled={!scopes.includes('compute')}>
            {busy ? t('正在核对…') : t('计算并核对')}
          </button>
        </fieldset>
        {!scopes.includes('compute') && <p>{t('请先单独允许本轮的“确定性计算”。')}</p>}
        <ErrorNotice error={error} />
        <p className="fine-print">
          {t(
            '情景金额使用浮点数且不逐年四舍五入；未计税费或通胀，不代表保证收益或实际账本。前次值仅供核对，不替代本次计算。',
          )}
        </p>
      </form>
    </details>
  );
}
