import { useState } from 'react';
import type { ReactNode } from 'react';
import type { ReconciliationDetail } from '../../../../../packages/contracts/src/reconciliation.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { Table } from './ReconciliationTable.tsx';
import { ExecutionResolutionControl } from './ExecutionResolutionControl.tsx';
import type { ResolutionControls } from './ExecutionResolutionControl.tsx';

export function FixedReconciliationDetails({
  report,
  fixed,
  controls,
}: {
  report: ReconciliationDetail;
  fixed: NonNullable<ReconciliationDetail['fixed']>;
  controls?: ResolutionControls | undefined;
}): ReactNode {
  const t = useI18n();
  const [page, setPage] = useState(0);
  const size = 10;
  const movements = [...fixed.observations].sort((a, b) => b.variants.length - a.variants.length);
  const quantity = (values: Array<string | null>): string =>
    values.map((v) => v ?? t('未知')).join(' / ');
  return (
    <section aria-label={t('固定快照核对')} className="fixed-comparison">
      <h4>{t('固定快照核对')}</h4>
      <p>
        {t('需处理的冲突或差异 {count} 项', { count: fixed.conflicts })} · {t('订单范围')} ·{' '}
        {fixed.orderCoverage === 'COMPLETE'
          ? t('完整声明')
          : fixed.orderCoverage === 'PARTIAL'
            ? t('部分可见')
            : t('没有订单数据')}
      </p>
      <p>{t('每列单独核对。余额和已结算现金不可相加，期权与交割净额分列，不汇总跨币种金额。')}</p>
      <details>
        <summary>{t('对账证据摘要')}</summary>
        {Object.entries({
          snapshot: fixed.snapshotHash,
          orders: fixed.ordersHash,
          bindings: fixed.bindingsHash,
          ledger: fixed.ledgerHash,
          report: report.evidenceHash,
        }).map(([key, hash]) => (
          <p key={key}>
            {key} · <code>{hash}</code>
          </p>
        ))}
      </details>
      <Table
        title={t('订单逐笔比对')}
        detailed
        rows={fixed.brokerOrders.map((row) => ({
          ...row,
          local: quantity([row.localQuantity, row.localFilled, row.localRemaining]),
          broker: quantity([row.brokerQuantity, row.brokerFilled, row.brokerRemaining]),
          reasons: row.issues.join(' · ') || '—',
        }))}
        fields={[
          ['intentId', '本地订单'],
          ['orderId', '券商订单'],
          ['instrumentId', '合约ID'],
          ['side', '方向'],
          ['currency', '币种'],
          ['brokerStatus', '快照状态'],
          ['localStatus', '本地状态'],
          ['broker', '快照委托 / 成交 / 剩余'],
          ['local', '本地委托 / 成交 / 剩余'],
          ['status', '结果'],
          ['reasons', '依据代码'],
        ]}
      />
      <Table
        title={t('期初范围与期权净额（USD）')}
        detailed
        rows={fixed.openings.map((row) => ({
          ...row,
          overlap: row.overlappingTradeIds.join(' · ') || '—',
        }))}
        fields={[
          ['symbol', '标的'],
          ['throughDate', '覆盖至（含当日）'],
          ['openingNet', '期初净额'],
          ['recordedNet', '已记期权净额'],
          ['unmappedTrades', '缺实际来源笔数'],
          ['overlap', '重叠交易'],
          ['status', '结果'],
        ]}
      />
      <Table
        title={t('账本事件与净额（USD）')}
        detailed
        rows={fixed.events.map((row) => ({
          ...row,
          ids: [row.contractRef, row.link?.instrumentId, row.tradeId, row.sourceRef]
            .filter(Boolean)
            .join(' · '),
          kindName:
            row.kind === 'LONG_OPEN'
              ? t('买入开仓')
              : row.kind === 'LONG_CLOSE'
                ? t('卖出平仓')
                : row.kind === 'LONG_EXPIRY'
                  ? t('无价值到期')
                  : row.kind === 'OPTION_OPEN'
                    ? t('期权开仓')
                    : row.kind === 'OPTION_CLOSE'
                      ? t('期权买回')
                      : t('股票交割'),
          unitsLabel:
            row.quantity + ' ' + (row.units === 'CONTRACTS' ? t('张（期权）') : t('股（股票）')),
          cash: row.link?.cashEventId,
          fill: row.link?.executionId,
          reasons: row.issues.join(' · ') || '—',
        }))}
        fields={[
          ['symbol', '标的'],
          ['day', '日期'],
          ['eventId', '账本事件编号'],
          ['kindName', '类型'],
          ['side', '方向'],
          ['unitsLabel', '数量与单位'],
          ['ids', '合约与来源'],
          ['cash', '现金流水编号'],
          ['fill', '原始成交编号'],
          ['netUsd', '个人账本净额'],
          ['executionNet', '成交回执净额'],
          ['bookedNet', '已入账净额'],
          ['status', '结果'],
          ['reasons', '依据代码'],
        ]}
      />
      <Table
        title={t('按币种核对的余额')}
        detailed
        rows={fixed.cashCoverage}
        fields={[
          ['currency', '币种'],
          ['at', '时间'],
          ['observedCash', '快照现金'],
          ['settledCash', '已结算现金'],
          ['status', '结果'],
        ]}
      />
      {movements.length > 0 && (
        <section aria-label={t('现金流水版本')}>
          <h4>
            {t('现金流水版本')} · {movements.length}
          </h4>
          <p>{t('以下数值以现金账单独立入账的净额为准，不推断税务成本或未提供的公司行为。')}</p>
          {movements.slice(page * size, (page + 1) * size).map((item) => {
            const decision = item.resolution;
            const selected =
              decision?.action === 'SELECT' && decision.observationRevision === item.revision
                ? decision.selectedFingerprint
                : null;
            return (
              <details key={item.key}>
                <summary>
                  {item.identity.eventId} · {item.identity.currency} · {item.variants.length}{' '}
                  {t('版本')} ·{' '}
                  {selected
                    ? t('采用版本')
                    : item.variants.length > 1
                      ? t('等待人工处理')
                      : t('本次提供')}
                </summary>
                <p>
                  {item.identity.accountId} · {item.identity.provider} · {item.identity.environment}{' '}
                  · {item.identity.namespace} · {item.identity.source}
                </p>
                <p>
                  {t('本次提供')} ·{' '}
                  {item.submitted
                    .map((m) => [m.at, m.kind, m.netAmount, m.currency, m.sourceRef].join(' '))
                    .join(' · ')}
                </p>
                {decision && (
                  <p>
                    {selected ? t('采用版本') : t('当前裁决已撤销或失效')} · {decision.at} ·{' '}
                    {decision.note} · {decision.selectedFingerprint}
                  </p>
                )}
                {item.variants.map((variant, index) => (
                  <article key={variant.fingerprint}>
                    <h5>
                      {t('版本')} {index + 1} {selected === variant.fingerprint && t('采用版本')}
                    </h5>
                    <p>
                      {variant.facts.at} · {variant.facts.kind} · {variant.facts.netAmount}{' '}
                      {variant.facts.currency} · {variant.facts.sourceRef}
                    </p>
                    <p>
                      {t('首份报告')} {variant.firstReportId} {t('· 快照')} {variant.snapshotId} /{' '}
                      {variant.snapshotRevision}
                    </p>
                    <code>{variant.fingerprint}</code>
                  </article>
                ))}
                {item.variants.length > 1 && controls && !report.stale && (
                  <ExecutionResolutionControl
                    item={item}
                    controls={controls}
                    reportId={report.id}
                    reportRevision={report.revision}
                  />
                )}
              </details>
            );
          })}
          {movements.length > size && (
            <div className="actions">
              <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>
                {t('上一页')} {t('现金流水版本')}
              </button>
              <span>
                {page + 1} / {Math.ceil(movements.length / size)}
              </span>
              <button
                type="button"
                disabled={(page + 1) * size >= movements.length}
                onClick={() => setPage(page + 1)}
              >
                {t('下一页')} {t('现金流水版本')}
              </button>
            </div>
          )}
        </section>
      )}
    </section>
  );
}
