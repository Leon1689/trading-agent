import { useI18n } from '../../shared/i18n.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';

export function BacktestFields({ canSave = false }: { canSave?: boolean } = {}): ReactNode {
  const t = useI18n();
  const [source, setSource] = useState('PROVIDER');
  return (
    <>
      <div className="form-grid">
        <label>
          {t('开始日期')}
          <input name="from" type="date" required />
        </label>
        <label>
          {t('结束日期')}
          <input name="to" type="date" required />
        </label>
        <label>
          {t('初始资金')}
          <input name="capital" type="number" step="any" required />
        </label>
        <label>
          {t('单边费用 / bps（10表示0.1%）')}
          <input name="costBps" type="number" step="any" required />
        </label>
        <label>
          {t('年化无风险利率 / 小数')}
          <input name="annualRiskFreeRate" type="number" step="any" required />
        </label>
        <label>
          {t('每年计量期数')}
          <input name="periodsPerYear" type="number" required />
        </label>
        <label>
          {t('再平衡')}
          <select name="rebalance" required defaultValue="">
            <option value="">{t('请明确选择')}</option>
            <option value="MONTHLY">{t('每月')}</option>
            <option value="ANNUAL">{t('每年')}</option>
            <option value="NONE">{t('不再平衡')}</option>
          </select>
        </label>
        <label>
          {t('基准代码（选填）')}
          <input name="benchmark" />
        </label>
      </div>
      <label>
        {t('标的权重（每行：代码 小数权重）')}
        <textarea name="weights" required placeholder={'AAA 0.5\nBBB 0.5'} />
      </label>
      <label>
        {t('数据来源')}
        <select
          name="seriesSource"
          value={source}
          onChange={(event) => setSource(event.target.value)}
        >
          <option value="PROVIDER">{t('已配置的历史数据源')}</option>
          <option value="PASTE">{t('粘贴自有复权序列')}</option>
        </select>
      </label>
      {source === 'PASTE' && (
        <fieldset>
          <legend>{t('明确输入数据及其口径')}</legend>
          <label>
            {t('来源描述')}
            <input name="seriesDescription" required maxLength={300} />
          </label>
          <label>
            {t('全部序列的共同币种')}
            <input name="seriesCurrency" required pattern="[A-Za-z]{3}" maxLength={3} />
          </label>
          <label>
            {t('日频序列（最多128 KiB、5000行）')}
            <textarea
              name="seriesText"
              required
              rows={8}
              placeholder={
                'date,symbol,adjustedClose\n2026-01-30,AAA,100\n2026-01-30,BBB,100\n2026-02-02,AAA,101\n2026-02-02,BBB,99'
              }
            />
          </label>
          <label className="check">
            <input type="checkbox" name="seriesAcknowledged" required />
            {t(
              '我明确按拆股与股息已计入的总回报复权价格研究；来源与币种由我声明，应用未独立核验。',
            )}
          </label>
          <p className="fine-print">
            {t(
              '三列无引号文本，各资产日期必须对齐；不补价或填零。请勿把不同币种直接混合；本任务不做FX换算。示例占位文字不会自动发送。',
            )}
          </p>
        </fieldset>
      )}
      <label className="check">
        <input key={String(canSave)} name="saveRun" type="checkbox" disabled={!canSave} />
        {t('保存不可变回测记录（需要私人研究和研究写入权限）')}
      </label>
      <p className="fine-print">
        {t(
          '首次提供的收盘价建仓，按已提供日期确定月/年末收盘再平衡，新仓位仅影响后续回报。费用包括首次建仓，不强制期末清仓；序列中的复权份额不等于可执行股数。缺数据不替换成样例。',
        )}
      </p>
    </>
  );
}
