import { useI18n } from '../../../shared/i18n.tsx';
import type { ReactNode } from 'react';

export function ResearchFields(): ReactNode {
  const t = useI18n();
  return (
    <>
      <label>
        {t('研究问题')}
        <textarea
          name="question"
          required
          placeholder={t('比较两家公司，或研究一个市场事件；请写明关注点。')}
        />
      </label>
      <label>
        {t('证券代码（逗号或空格分隔）')}
        <input name="symbols" placeholder={t('例如 AAPL, MSFT')} />
      </label>
      <details>
        <summary>{t('研究范围与数据')}</summary>
        <fieldset>
          <legend>{t('财务报表（有标的时查询）')}</legend>
          {[
            ['income', t('利润表')],
            ['balance', t('资产负债表')],
            ['cashflow', t('现金流量表')],
            ['ratios', t('财务比率')],
          ].map(([key, label]) => (
            <label key={key} className="check-label">
              <input type="checkbox" name="statement" value={key} defaultChecked />
              {label}
            </label>
          ))}
          <label>
            {t('报告周期')}
            <select name="financialPeriod">
              <option value="quarter">{t('季度')}</option>
              <option value="annual">{t('年度')}</option>
            </select>
          </label>
          <label>
            {t('每张报表期数')}
            <input name="financialLimit" type="number" min="1" max="20" defaultValue="8" />
          </label>
          <p className="fine-print">
            {t('不同报告币种和周期分开呈现，不自动换汇或补齐缺失报表。')}
          </p>
        </fieldset>
        <div className="form-grid">
          <label>
            {t('历史价格起日')}
            <input name="historyFrom" type="date" />
          </label>
          <label>
            {t('历史价格止日')}
            <input name="historyTo" type="date" />
          </label>
          <label>
            {t('财报日历起日')}
            <input name="calendarFrom" type="date" />
          </label>
          <label>
            {t('财报日历止日')}
            <input name="calendarTo" type="date" />
          </label>
          <label>
            {t('新闻起日')}
            <input name="newsFrom" type="date" />
          </label>
          <label>
            {t('新闻止日')}
            <input name="newsTo" type="date" />
          </label>
          <label>
            {t('分析师资料')}
            <select name="analysts">
              <option value="">{t('不查询')}</option>
              <option value="ratings">{t('评级')}</option>
              <option value="targets">{t('目标价')}</option>
              <option value="estimates">{t('业绩预估')}</option>
            </select>
          </label>
          <label>
            {t('市场榜单')}
            <select name="screen">
              <option value="">{t('不查询')}</option>
              <option value="active">{t('成交活跃')}</option>
              <option value="gainers">{t('涨幅榜')}</option>
              <option value="losers">{t('跌幅榜')}</option>
            </select>
          </label>
        </div>
        <p className="fine-print">
          {t('历史价格、日历和新闻范围必须成对填写日期；未配置来源会显示缺项。')}
        </p>
      </details>
    </>
  );
}
