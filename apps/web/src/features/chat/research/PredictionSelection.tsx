import { useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../../../shared/i18n.tsx';

export function PredictionSelection(): ReactNode {
  const t = useI18n();
  const [market, setMarket] = useState('');
  return (
    <>
      <label>
        {t('事件与结算条件')}
        <textarea name="question" required />
      </label>
      <label>
        {t('来源')}
        <select name="platform" onChange={() => setMarket('')}>
          <option value="kalshi">Kalshi</option>
          <option value="polymarket">Polymarket</option>
        </select>
      </label>
      <label>
        {t('只查指定市场 ID（可选）')}
        <input
          name="predictionMarketId"
          maxLength={200}
          autoComplete="off"
          value={market}
          onChange={(event) => setMarket(event.target.value)}
          aria-describedby="market-lookup-note"
        />
      </label>
      <p id="market-lookup-note" className="fine-print">
        {t('填写 ID 只查该市场和结算规则。留空则按数量读取列表。提问不会自动筛选全市场。')}
      </p>
      {!market.trim() && (
        <label>
          {t('本次返回事件数量（1–100，受部署数据源上限约束）')}
          <input name="limit" type="number" min={1} max={100} step={1} defaultValue={10} required />
        </label>
      )}
    </>
  );
}
