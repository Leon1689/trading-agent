import { useI18n } from '../../shared/i18n.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { ExecutionObservationReportDto } from '../../../../../packages/contracts/src/execution-observations.ts';

export function ExecutionObservationDetails({
  report,
  renderResolution,
}: {
  report: ExecutionObservationReportDto;
  renderResolution?: (item: ExecutionObservationReportDto['items'][number]) => ReactNode;
}): ReactNode {
  const t = useI18n();
  const [page, setPage] = useState(0);
  const size = 10;
  const maxPage = Math.max(0, Math.ceil(report.items.length / size) - 1);
  const current = Math.min(page, maxPage);
  return (
    <section aria-label={t('跨快照成交证据')}>
      <h4>{t('跨快照成交证据')}</h4>
      <p>
        {t('本人声明范围（USER_DECLARED）：')}
        {report.namespace.provider} / {report.namespace.environment} / {report.namespace.namespace}
        {t('。未过账；原始成交窗口不等于完整历史。')}
      </p>
      <p>
        {t('稳定键')}
        {report.summary.uniqueKeys}
        {t('· 冲突')}
        {report.summary.conflicts}
        {t('· 未决')} {report.summary.unresolved}
      </p>
      <p>
        {t(
          '相同原始字段视为同一版本；任何字段变化保守列为冲突（包括格式或费用补充），请核对原始来源。复核意见不会选定版本或删除冲突；需通过独立裁决预览明确选择。',
        )}
      </p>
      {report.items.slice(current * size, (current + 1) * size).map((item) => (
        <article className="notification" key={item.key}>
          <div>
            <h4>
              {t('成交')}
              {item.identity.executionId} ·{' '}
              {item.status === 'CONFLICT'
                ? t('内容冲突，待核对')
                : item.status === 'NEW'
                  ? t('首次登记')
                  : t('已有记录')}
            </h4>
            <p>
              {t('账户')} {item.identity.accountId} {t('· 来源')} {item.identity.source}
              {t('· 登记版本')} {item.revision}
            </p>
            {item.resolution && (
              <p>
                {t('本人裁决版本')}
                {item.resolution.revision} ·{' '}
                {item.resolution.action === 'REVOKE'
                  ? t('已撤销，恢复未决')
                  : item.resolution.observationRevision !== item.revision
                    ? t('新观测已使选择失效')
                    : t('本人选择，非券商事实核验')}{' '}
                · {item.resolution.selectedFingerprint ?? t('未选择')} · {item.resolution.note}
              </p>
            )}
            {item.status === 'CONFLICT' && renderResolution?.(item)}
            <details>
              <summary>
                {t('查看')}
                {item.variants.length}
                {t('个原始版本与引用')}
              </summary>
              {item.variants.map((variant, index) => (
                <section key={variant.fingerprint}>
                  <h5>
                    {t('版本')}
                    {index + 1}
                  </h5>
                  <dl>
                    {Object.entries(variant.facts).map(([key, value]) => (
                      <div key={key}>
                        <dt>{key}</dt>
                        <dd>{value === null ? t('未知') : String(value)}</dd>
                      </div>
                    ))}
                  </dl>
                  <details>
                    <summary>
                      {variant.references.length}
                      {t('条固定快照引用')}
                    </summary>
                    <ul>
                      {variant.references.map((ref) => (
                        <li key={`${ref.snapshotId}:${ref.snapshotRevision}:${ref.rowIndex}`}>
                          {t('快照')}
                          {ref.snapshotId} / {ref.snapshotRevision}
                          {t('· 第')}
                          {ref.rowIndex + 1}
                          {t('行 · 首次报告')}
                          {ref.firstReportId}
                        </li>
                      ))}
                    </ul>
                  </details>
                </section>
              ))}
            </details>
          </div>
        </article>
      ))}
      {maxPage > 0 && (
        <div className="actions">
          <button type="button" disabled={current === 0} onClick={() => setPage(current - 1)}>
            {t('上一页成交证据')}
          </button>
          <span>
            {current + 1} / {maxPage + 1}
          </span>
          <button type="button" disabled={current === maxPage} onClick={() => setPage(current + 1)}>
            {t('下一页成交证据')}
          </button>
        </div>
      )}
      {report.unresolved.length > 0 && (
        <details>
          <summary>
            {t('查看')}
            {report.unresolved.length}
            {t('条未决原观测')}
          </summary>
          {report.unresolved.map((row) => (
            <article key={row.rowIndex}>
              <p>
                {t('第')}
                {row.rowIndex + 1}
                {t('行 ·')}
                {row.reason}
              </p>
              <dl>
                {Object.entries(row.facts).map(([key, value]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>{value === null ? t('未知') : String(value)}</dd>
                  </div>
                ))}
              </dl>
            </article>
          ))}
        </details>
      )}
    </section>
  );
}
