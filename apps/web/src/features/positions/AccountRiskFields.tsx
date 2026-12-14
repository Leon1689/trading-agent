import { useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../../shared/i18n.tsx';

export function AccountRiskFields({ statement = false }: { statement?: boolean }): ReactNode {
  const t = useI18n();
  const [enabled, setEnabled] = useState(false);
  return (
    <div className="result-section">
      <label className="check">
        <input
          type="checkbox"
          name="includeRisk"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
        />
        {t('分析本期重复敞口、集中度与再平衡目标')}
      </label>
      {enabled && (
        <>
          <p className="muted">
            {t('只使用本期持仓。比例填十进制小数，例如 0.1 表示 10%。输入示例不会用于计算。')}
          </p>
          <div className="form-grid">
            <label>
              {t('单一底层绝对敞口占比上限')}
              <input name="maxGrossWeight" autoComplete="off" placeholder="0.7" required />
            </label>
            <label>
              {t('统一标的价格变动假设')}
              <input name="shockFraction" autoComplete="off" placeholder="-0.1" required />
            </label>
          </div>
          <label>
            {t('ETF 成分，每行填基金资产 ID、底层 ID、显示名、权重、含时区的时点、来源。')}
            <textarea
              name="fundComponents"
              rows={3}
              spellCheck={false}
              autoComplete="off"
              placeholder="ETF-X | GLOBAL-A | ALPHA | 0.6 | 2026-03-08T20:00:00Z | Example"
            />
          </label>
          <p className="muted">
            {t('仅支持单层、无杠杆的多头股票成分。每只基金权重合计须等于 1。')}
          </p>
          <label>
            {t(
              '期权，每行填期权资产 ID、底层 ID、标的代码、币种、标的价、每份 Delta、含时区的时点、来源。',
            )}
            <textarea
              name="optionObservations"
              rows={2}
              spellCheck={false}
              autoComplete="off"
              placeholder={
                'CALL-A | GLOBAL-A | BETA | EUR | 110 | ' +
                (statement ? '0.02' : 'SNAPSHOT') +
                ' | 2026-03-08T20:00:00Z | Example'
              }
            />
          </label>
          <p className="muted">
            {statement
              ? t('对账单须明确填写每份 Delta。所有手填数值仅作为情景。')
              : t('填写 SNAPSHOT 读取合约自身的每份 Delta 观测。手填 Delta 只用于独立情景。')}
          </p>
          <label>
            {t('再平衡目标可留空。每行填底层 ID 和绝对敞口目标占比。')}
            <textarea
              name="targetWeights"
              rows={3}
              spellCheck={false}
              autoComplete="off"
              placeholder={'GLOBAL-A | 0.6\nGLOBAL-B | 0.4'}
            />
          </label>
          <p className="muted">
            {t(
              '字段以竖线分隔。目标须覆盖全部底层，合计为 1。按当前绝对敞口预算核算差额，不发起交易。',
            )}
          </p>
        </>
      )}
    </div>
  );
}
