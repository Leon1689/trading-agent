import type { MessageKey } from '../../shared/messages.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { ExecutionResolutionControl } from './ExecutionResolutionControl.tsx';
import type { ResolutionControls } from './ExecutionResolutionControl.tsx';
import { ExecutionObservationDetails } from './ExecutionObservationDetails.tsx';
import { CashReconciliationDetails } from './CashReconciliationDetails.tsx';
import { Table } from './ReconciliationTable.tsx';
import { FixedReconciliationDetails } from './FixedReconciliationDetails.tsx';
import type { ReactNode } from 'react';
import type { ReconciliationDetail } from '../../../../../packages/contracts/src/reconciliation.ts';
const limits: Record<string, MessageKey> = {
  HUMAN_SELECTED_STATEMENT_EVIDENCE: '已按人工选择核算流水，原始版本仍保留',
  CASH_COVERAGE_INCOMPLETE: '存在尚未核实的币种、余额或现金流水',
  ORDER_WINDOW_NOT_COMPLETE_HISTORY: '订单范围不完整，未出现的订单状态未知',
  LINKS_AND_UNITS_ARE_HUMAN_DECLARATIONS: '账本事件的关联和单位由本人声明',
  HUMAN_SELECTED_EXECUTION_EVIDENCE:
    '成交汇总采用本人裁决的原始版本，不是券商完整历史或自动过账依据',
  NON_ATOMIC_BROKER_SNAPSHOT: '券商各接口并非原子快照',
  EXECUTION_WINDOW_NOT_COMPLETE_HISTORY: '成交窗口不代表完整历史',
  NO_AUTOMATIC_LEDGER_POSTING: '不会自动过账',
  CASH_TAX_COST_OPTIONS_AND_CORPORATE_ACTIONS_NOT_RECONCILED:
    '现金、税务成本、期权及公司行为尚未对账',
  SYNTHETIC_INPUT_NOT_ACCOUNT_EVIDENCE: '合成输入，不是真实账户证据',
  STALE_OR_UNKNOWN_SNAPSHOT_TIME: '快照获取时间过期或未知',
  NO_ATOMIC_AS_OF_TIME: '未提供原子业务时点',
  EXECUTIONS_UNAVAILABLE: '成交窗口不可用，不能按零成交处理',
  CASH_USER_DECLARATION_NOT_BROKER_VERIFIED: '现金核对基于本人声明，尚未完成券商完整历史验证',
  TAX_COST_OPTIONS_AND_CORPORATE_ACTIONS_NOT_RECONCILED: '税务成本、期权及完整公司行为仍未对账',
};
export function ReconciliationDetails({
  report,
  resolutionControls,
}: {
  report: ReconciliationDetail;
  resolutionControls?: ResolutionControls;
}): ReactNode {
  const t = useI18n();
  function download(): void {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = `reconciliation-${report.id.replace(/[^A-Za-z0-9_-]/g, '')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <section aria-label={t('对账报告详情')} className="result-section">
      <h3>
        {t('账户')} {report.accountId} ·{' '}
        {report.status === 'REVIEWED' ? t('已记录人工复核') : t('等待人工复核')}
      </h3>
      <p>
        {t('报告')}
        {report.id}
        {t('· 版本')}
        {report.revision}
        {t('· 快照')}
        {report.snapshotId} / {report.snapshotRevision}
        {t('· 账本版本')}
        {report.ledgerRevision}
      </p>
      <p>
        {t('来源：')}
        {report.source ?? t('未知')}
        {t('· 输入依据：')}
        {report.inputAuthority}
        {t('· 数据时点：')}
        {report.asOf ?? t('未知')}
        {t('· 获取时间：')}
        {report.receivedAt ?? t('未知')}
      </p>
      <p>
        {t('数量差异')}
        {report.summary.positionDifferences}
        {t('· 持仓未决')}
        {report.summary.positionUnresolved} {t('· 成交问题')}
        {report.summary.executionIssues}
      </p>
      {report.stale && (
        <p className="notice" role="status">
          {t('报告已过期。快照、账本、绑定、订单、登记或裁决已变化或无法核实，请重新生成报告。')}
        </p>
      )}
      <Table
        title={t('持仓差异')}
        rows={report.positions}
        fields={[
          ['symbol', '账本标的'],
          ['instrumentId', '合约ID'],
          ['currency', '币种'],
          ['ledgerQuantity', '账本数量'],
          ['brokerQuantity', '券商数量'],
          ['difference', '券商减账本'],
          ['status', '结果'],
          ['reason', '依据代码'],
        ]}
      />
      {report.executionObservations && (
        <ExecutionObservationDetails
          report={report.executionObservations}
          renderResolution={
            !report.stale && resolutionControls
              ? (item) => (
                  <ExecutionResolutionControl
                    key={`${report.id}:${report.revision}:${item.key}:${item.revision}:${item.resolution?.revision ?? 0}`}
                    item={item}
                    reportId={report.id}
                    reportRevision={report.revision}
                    controls={resolutionControls}
                  />
                )
              : undefined
          }
        />
      )}
      <Table
        title={t('成交窗口')}
        rows={report.executions}
        fields={[
          ['executionId', '成交ID'],
          ['orderRef', '订单引用'],
          ['intentId', '本地订单'],
          ['instrumentId', '合约ID'],
          ['side', '方向'],
          ['quantity', '数量'],
          ['price', '价格'],
          ['commission', '费用'],
          ['currency', '币种'],
          ['asOf', '成交时点'],
          ['occurrences', '观测次数'],
          ['evidenceBasis', '裁决证据依据'],
          ['resolutionRevision', '采用的裁决版本'],
          ['status', '结果'],
        ]}
      />
      <Table
        title={t('订单成交汇总')}
        rows={report.orderFills}
        fields={[
          ['intentId', '本地订单'],
          ['brokerOrderId', '券商订单'],
          ['symbol', '标的'],
          ['visibleQuantity', '窗口内数量'],
          ['reportedFilledQuantity', '回执累计数量'],
          ['knownCommission', '已知费用'],
          ['commissionComplete', '费用是否完整'],
          ['status', '结果'],
        ]}
      />
      {report.fixed ? (
        <FixedReconciliationDetails
          report={report}
          fixed={report.fixed}
          controls={resolutionControls}
        />
      ) : (
        <p>{t('历史报告未保存完整源摘要，仅供查阅。')}</p>
      )}
      {report.cash && report.cash.length > 0 && <CashReconciliationDetails rows={report.cash} />}
      <h4>{t('边界与未决事项')}</h4>
      <ul>
        {report.limitations.map((item) => (
          <li key={item}>{Object.hasOwn(limits, item) ? t(limits[item]!) : item}</li>
        ))}
        {report.missing.map((item, index) => (
          <li key={`missing-${index}`}>
            {t('来源缺项：')}
            {item}
          </li>
        ))}
      </ul>
      {report.review && (
        <div>
          <h4>{t('人工复核记录')}</h4>
          <p>{report.review.note}</p>
          <p>{report.review.at}</p>
        </div>
      )}
      <p className="notice">
        {t('复核只保存意见，不消除差异、不修改账本或券商成本，也不确认或提交订单。')}
      </p>
      <button type="button" onClick={download}>
        {t('导出对账报告 JSON')}
      </button>
    </section>
  );
}
