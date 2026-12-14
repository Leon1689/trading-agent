import { AccountRiskFields } from './AccountRiskFields.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../../shared/i18n.tsx';
import { localizedDisplay } from '../../shared/models.ts';
import type { SnapshotChoice } from './consolidation-input.ts';

type Choice = SnapshotChoice & { asOf?: unknown; receivedAt?: unknown };
export function ComparisonFields({
  selections,
  snapshots,
}: {
  selections: Record<string, string>;
  snapshots: readonly Choice[];
}): ReactNode {
  const t = useI18n();
  const [previous, setPrevious] = useState(false);
  const selected = Object.entries(selections).filter(([, id]) => !!id);
  return (
    <fieldset>
      <legend>{t('统一资产与基准币种')}</legend>
      <div className="form-grid">
        <label>
          {t('基准币种')}
          <input name="baseCurrency" placeholder="USD" required maxLength={3} autoComplete="off" />
        </label>
        <label>
          {t('日期比较时区')}
          <input name="timeZone" placeholder="America/New_York" required autoComplete="off" />
        </label>
      </div>
      <label className="check">
        <input
          name="comparePrevious"
          type="checkbox"
          checked={previous}
          onChange={(event) => setPrevious(event.target.checked)}
        />
        {t('与上期对照。同一时区相邻日期的相同时刻记为日变化。')}
      </label>
      {previous && (
        <div className="form-grid">
          {selected.map(([accountId, id], index) => (
            <label key={accountId}>
              {t('上期固定快照')} · {accountId}
              <select name={'previous-' + index} defaultValue="" required>
                <option value="">{t('请选择')}</option>
                {snapshots
                  .filter((item) => item.accountId === accountId && item.id !== id)
                  .map((item) => (
                    <option value={item.id} key={item.id}>
                      {localizedDisplay(item.asOf ?? item.receivedAt, t)} · {item.id}
                    </option>
                  ))}
              </select>
            </label>
          ))}
        </div>
      )}
      <label>
        {t('直接汇率，每行依次填写原币种、每单位折合基准币金额、含时区的时点、来源。')}
        <textarea
          name="fx"
          rows={3}
          placeholder="EUR | 1.2 | 2026-03-08T20:00:00Z | Example"
          spellCheck={false}
          autoComplete="off"
        />
      </label>
      <p className="muted">{t('每期每个非基准币种都需提供同一时点的直接汇率。同币种留空。')}</p>
      <label>
        {t('缺少统一标识时，每行填写账户、账户内合约 ID、统一资产 ID、映射依据。')}
        <textarea
          name="identities"
          rows={3}
          placeholder="DU2 | remote-9 | GLOBAL-A | Example"
          spellCheck={false}
          autoComplete="off"
        />
      </label>
      <p className="muted">
        {t(
          '字段以竖线分隔。相同代码未必是同一资产，映射须对两期都有效。保留原始现金和持仓，缺项不补零。',
        )}
      </p>
      <AccountRiskFields />
    </fieldset>
  );
}
