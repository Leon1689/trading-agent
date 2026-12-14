import { OptionContractTerms, OptionMeanings } from './OptionContractTerms.tsx';
import { useI18n } from '../../../shared/i18n.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { z } from 'zod';
import {
  SupplierOptionMetricsSchema,
  SupplierDecimalSchema,
} from '../../../../../../packages/contracts/src/option-metrics.ts';

const rowSchema = z.object({
  underlying: z.string().optional(),
  contract: z.string().min(1).max(80),
  expiration: z.iso.date().nullable(),
  right: z.enum(['CALL', 'PUT']).nullable(),
  strike: SupplierDecimalSchema.nullable(),
  bid: SupplierDecimalSchema.nullable(),
  ask: SupplierDecimalSchema.nullable(),
  last: SupplierDecimalSchema.nullable(),
  supplierMetrics: SupplierOptionMetricsSchema.optional(),
});
const envelopeSchema = z.object({
  source: z.string().nullable(),
  mode: z.string().nullable(),
  data: z.array(z.unknown()).max(1000),
  complete: z.boolean().nullable(),
});

export function OptionMetricsView({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const show = (value: string | null): string => value ?? t('未知');
  const [page, setPage] = useState(0);
  const parsed = envelopeSchema.safeParse(value);
  if (!parsed.success) return <p>{t('期权来源结果缺失或格式不完整，未生成指标。')}</p>;
  const envelope = parsed.data;
  const valid = envelope.data.flatMap((row) => {
    const item = rowSchema.safeParse(row);
    if (!item.success) return [];
    const r = item.data.supplierMetrics?.reporting;
    if (
      r &&
      (r.contract !== item.data.contract ||
        r.underlying !== item.data.underlying ||
        r.expiry !== item.data.expiration ||
        r.side !== item.data.right ||
        r.strike !== item.data.strike ||
        envelope.source !== 'alpaca' ||
        envelope.mode !== (r.feedRequested === 'opra' ? 'live' : 'delayed'))
    )
      return [];
    return [item.data];
  });
  const rows = valid.filter(
    (row) =>
      envelope.data.filter(
        (item) =>
          item && typeof item === 'object' && 'contract' in item && item.contract === row.contract,
      ).length === 1,
  );
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / 10) - 1));
  return (
    <section className="result-section" aria-label={t('供应商期权指标')}>
      <h4>
        {t('供应商期权指标 ·')}
        {show(envelope.source)}
      </h4>
      <p>
        {t('供应商报告值，与自行输入参数计算的 BS/CRR 估值分开。数据模式：')}
        {show(envelope.mode)}
        {t('。只展示当前来源页，完整返回：')}
        {envelope.complete === true ? t('是') : envelope.complete === false ? t('否') : t('未知')}。
      </p>
      <p className="fine-print">
        {t(
          'IV/Greeks 的单位与计算时点尚未核实，保持原值，不换成百分比、每日 Theta、每百分点 Vega 或每张合约敞口。报价时点不代表 Greeks 时点；未核实乘数及交割物。',
        )}
      </p>
      {rows.some((row) => row.supplierMetrics?.meanings) && <OptionMeanings />}
      {rows.length !== envelope.data.length && (
        <p role="status">
          {t('排除')} {envelope.data.length - rows.length} {t('条损坏或身份重复的记录。')}
        </p>
      )}
      {rows.length === 0 && <p>{t('本页没有可核对的期权指标；空返回不证明市场没有这些合约。')}</p>}
      {rows.slice(current * 10, current * 10 + 10).map((row) => {
        const metric = row.supplierMetrics;
        return (
          <details key={row.contract} className="security-card" open>
            <summary>
              {row.contract} · {show(row.expiration)} · {show(row.right)} · K {show(row.strike)}
            </summary>
            <p>
              {t('来源买价')}
              {show(row.bid)}
              {t('· 卖价')}
              {show(row.ask)}
              {t('· 最近成交')}
              {show(row.last)}
              {t('；价格币种未在此来源行中明确，不保证当前可成交。')}
            </p>
            {!metric ? (
              <p>{t('旧记录未保存指标来源契约；可导出原始 JSON 核对，未补造单位或时点。')}</p>
            ) : (
              <>
                <p>
                  {t('行情源')}
                  {metric.feed}：
                  {metric.feed === 'indicative'
                    ? t('成交延迟，报价经修改；不是实时可执行报价')
                    : t('请求 OPRA，仍需核对实际订阅和时点')}
                  。
                </p>
                <p className="fine-print">
                  {t('报价：')}
                  {show(metric.quoteAsOf)}
                  {t('；成交：')}
                  {show(metric.tradeAsOf)}
                  {t('；快照获取：')}
                  {metric.receivedAt}
                  {t('。IV/Greeks 计算时点：未知。')}
                </p>
                {metric.reporting && <OptionContractTerms info={metric.reporting} />}
                <div
                  className="table-scroll"
                  role="region"
                  aria-label={t('供应商原始指标，可左右滚动')}
                  tabIndex={0}
                >
                  <table>
                    <thead>
                      <tr>
                        <th>{t('字段')}</th>
                        <th>{t('原始数值')}</th>
                        <th>{t('单位')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>IV</td>
                        <td>{show(metric.impliedVolatility)}</td>
                        <td>{t('供应商原生单位未核实')}</td>
                      </tr>
                      {(['delta', 'gamma', 'theta', 'vega', 'rho'] as const).map((field) => (
                        <tr key={field}>
                          <td>{field}</td>
                          <td>{show(metric.greeks[field])}</td>
                          <td>{t('供应商原生单位未核实')}</td>
                        </tr>
                      ))}
                      <tr>
                        <td>{t('未平仓量 OI')}</td>
                        <td>{show(metric.openInterest.value)}</td>
                        <td>{t('张合约')}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p>
                  {t('OI 来源：')}
                  {metric.openInterest.source}
                  {t('；数据日期：')}
                  {show(metric.openInterest.dataDate)}
                  {t('；获取时间：')}
                  {show(metric.openInterest.receivedAt)}
                  {t('。日期不是精确采样时刻，不用报价时间替代。')}
                </p>
                {metric.openInterest.reason && (
                  <p role="status">
                    {t('OI 缺项：')}
                    {metric.openInterest.reason}
                  </p>
                )}
              </>
            )}
          </details>
        );
      })}
      {rows.length > 10 && (
        <div className="toolbar">
          <button type="button" disabled={current === 0} onClick={() => setPage(current - 1)}>
            {t('上一页指标')}
          </button>
          <span>
            {current + 1} / {Math.ceil(rows.length / 10)}
          </span>
          <button
            type="button"
            disabled={(current + 1) * 10 >= rows.length}
            onClick={() => setPage(current + 1)}
          >
            {t('下一页指标')}
          </button>
        </div>
      )}
      <p className="fine-print">
        {t('未拟单或下单；字段齐全也不代表通过 Wheel 覆盖检查或获得交易授权。')}
      </p>
    </section>
  );
}
