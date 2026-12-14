import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import { localizedDisplay } from '../../shared/models.ts';
import { useState } from 'react';
import type { ReactNode } from 'react';
const statuses: Record<string, MessageKey> = {
  EXECUTIONS_UNAVAILABLE: '成交窗口不可用，不能按零成交处理',
  LOCAL_ONLY: '仅本地可见',
  SNAPSHOT_ONLY: '仅快照可见',
  CONFLICT: '内容冲突',
  DIFFERENCE_DECLARED: '已确认范围有差异',
  MATCH_DECLARED: '声明范围内一致',
  UNVERIFIED: '范围未知',
  NO_STATEMENT: '缺少现金流水表',
  AMBIGUOUS_CURRENCY: '币种或来源不唯一',
  CLOSING_TIME_MISMATCH: '期末时点不一致',
  NOT_LINKED: '关联未提供',
  LEGACY_UNSPECIFIED: '范围未知',
  RECORDED_OVERLAP: '截至日期内有重复',
  DECLARED_NO_RECORDED_OVERLAP: '已记录范围无重叠',
  MATCH: '数量一致',
  DIFFERENCE: '数量有差异',
  UNRESOLVED: '数据未决',
  UNMAPPED_LEDGER: '账本项未映射',
  UNMAPPED_BROKER: '券商项未映射',
  LINKED: '成交已关联本地订单',
  CROSS_SNAPSHOT_CONFLICT: '跨快照内容冲突，未计入汇总',
  INVALID_EXECUTION_ID: '成交ID无效',
  CONFLICTING_DUPLICATES: '重复成交记录冲突',
  ACCOUNT_MISMATCH: '账户不一致',
  AMBIGUOUS_ORDER_REF: '订单引用不唯一',
  UNLINKED_ORDER_REF: '没有唯一订单引用',
  IDENTITY_MISMATCH: '合约/方向/币种不一致',
  INVALID_EXECUTION_AMOUNT: '成交数量或价格无效',
  OVERFILLED: '可见成交超过委托数量',
  REPORTED_FILL_UNKNOWN: '券商累计成交未知',
  VISIBLE_QUANTITY_MATCH: '可见数量与回执一致',
  VISIBLE_EXCEEDS_RECEIPT: '可见成交超过回执',
  VISIBLE_WINDOW_GAP: '可见窗口存在缺口',
};

export function Table({
  title,
  rows,
  fields,
  detailed = false,
}: {
  title: string;
  rows: Record<string, unknown>[];
  fields: [string, MessageKey][];
  detailed?: boolean;
}): ReactNode {
  const t = useI18n();
  const [page, setPage] = useState(0);
  const size = 50;
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / size) - 1));
  return (
    <section>
      <h4>{t('{title} · {count}项', { title, count: rows.length })}</h4>
      {rows.length === 0 ? (
        <p>{t('此报告没有返回条目；完整性与缺项见下方来源说明。')}</p>
      ) : (
        <>
          <div
            className="table-scroll"
            role="region"
            aria-label={t('{title}，可左右滚动', { title })}
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  {fields.map(([key, label]) => (
                    <th key={key}>{t(label)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(current * size, (current + 1) * size).map((row, index) => (
                  <tr key={current * size + index}>
                    {fields.map(([key]) => (
                      <td key={key}>
                        {key === 'status'
                          ? detailed && row[key] === 'MATCH'
                            ? t('核对一致')
                            : detailed && row[key] === 'DIFFERENCE'
                              ? t('核对有差异')
                              : Object.hasOwn(statuses, String(row[key]))
                                ? t(statuses[String(row[key])]!)
                                : localizedDisplay(row[key], t)
                          : localizedDisplay(row[key], t)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > size && (
            <div className="actions">
              <button type="button" disabled={current === 0} onClick={() => setPage(current - 1)}>
                {t('上一页')} {title}
              </button>
              <span>
                {current + 1} / {Math.ceil(rows.length / size)}
              </span>
              <button
                type="button"
                disabled={(current + 1) * size >= rows.length}
                onClick={() => setPage(current + 1)}
              >
                {t('下一页')} {title}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
