import { useState, useRef, useEffect } from 'react';
import type { ReactNode } from 'react';
import type { z } from 'zod';
import type { SavedExecutionBudgetSchema } from '../../../../../packages/contracts/src/execution-budget.ts';
import { ProtectionReportSchema } from '../../../../../packages/contracts/src/execution-protection.ts';
import type {
  ProtectionReport,
  ProtectionProofSchema,
} from '../../../../../packages/contracts/src/execution-protection.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { brokerReadChanged, onBrokerReadChange } from '../../shared/broker-read-events.ts';
import { explanations } from '../../shared/protection-notices.ts';
import './execution-protection.css';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { budgetDollars } from './execution-budget-input.ts';

type Policy = z.infer<typeof SavedExecutionBudgetSchema>;
export function ProtectionFields({ policy }: { policy: Policy | null }): ReactNode {
  const t = useI18n();
  const rule = policy?.protection;
  const [enabled, setEnabled] = useState(!!rule);
  const [action, setAction] = useState('KEEP');
  const remove = action === 'REMOVE';
  return (
    <fieldset>
      <legend>{t('整户净值与仓位保护')}</legend>
      {!rule ? (
        <label className="check">
          <input
            name="protect"
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          {t('启用整户保护')}
        </label>
      ) : (
        <input type="hidden" name="protect" value="on" />
      )}
      {enabled && (
        <>
          <p>
            {t(
              '净值取美元现金加持仓市值。总仓位合计股票市值及期权市值绝对值和行权名义金额两者中较大者。平仓不提前释放额度。',
            )}
          </p>
          <div className="form-grid">
            <label>
              {t('净值暂停线 / USD')}
              <input
                name="pauseNav"
                inputMode="decimal"
                required
                disabled={remove}
                defaultValue={rule ? budgetDollars(rule.pauseAtNavMinor) : ''}
              />
            </label>
            <label>
              {t('仓位总额上限 / USD')}
              <input
                name="maxGross"
                inputMode="decimal"
                required
                disabled={remove}
                defaultValue={rule ? budgetDollars(rule.maxGrossMinor) : ''}
              />
            </label>
            <label>
              {t('最低保留资金 / USD')}
              <input
                name="minCash"
                inputMode="decimal"
                required
                disabled={remove}
                defaultValue={rule ? budgetDollars(rule.minCashMinor) : ''}
              />
            </label>
            <label>
              {t('回撤暂停比例 / 基点（100 基点等于 1%）')}
              <input
                name="maxDrawdownBps"
                inputMode="numeric"
                required
                disabled={remove}
                defaultValue={rule?.maxDrawdownBps ?? ''}
              />
            </label>
            <label>
              {t('快照最长有效秒数（1–3600）')}
              <input
                name="maxAgeSeconds"
                inputMode="numeric"
                required
                disabled={remove}
                defaultValue={rule?.maxAgeSeconds ?? ''}
              />
            </label>
          </div>
          <p>
            {t(
              '按本人刷新复核过的快照记录净值峰值。达到暂停线或回撤比例会持续阻止新增提交。快照之间无连续监测，不会自动卖出。',
            )}
          </p>
          {rule && <p>{t('重置或移除保护须先保存暂停，再单独确认，恢复需另行保存。')}</p>}
          {rule && policy.status === 'PAUSED' && (
            <label>
              {t('暂停期间的保护设置')}
              <select
                name="guardAction"
                defaultValue="KEEP"
                onChange={(e) => setAction(e.target.value)}
              >
                <option value="KEEP">{t('保留峰值与触线记录')}</option>
                <option value="RESET">{t('重置峰值与触线记录')}</option>
                <option value="REMOVE">{t('移除整户保护')}</option>
              </select>
            </label>
          )}
          <label className="check">
            <input key={action} type="checkbox" name="ackProtect" required />
            {t('我确认当前保护设置和所选操作。保存会使旧复核失效。')}
          </label>
        </>
      )}
    </fieldset>
  );
}
type Stamp = Pick<z.infer<typeof ProtectionProofSchema>, 'source' | 'revision' | 'expiresAt'>;
export function ProtectionStamp({ proof }: { proof: Stamp }): ReactNode {
  const t = useI18n();
  return (
    <>
      <p>
        {proof.source === 'SYNTHETIC_FIXTURE'
          ? t('合成快照 · 仅限隔离演练')
          : t('IBKR PAPER 只读快照 · 订单可见范围限当前券商会话')}
      </p>
      <p>
        {t('整户保护复核版本 {version}，有效至 {at}。', {
          version: proof.revision,
          at: proof.expiresAt,
        })}
      </p>
    </>
  );
}
export function ProtectionDetails({ report: r }: { report: ProtectionReport }): ReactNode {
  const t = useI18n();
  const amounts = [
    ['观察净值 / USD', r.netMinor],
    ['已复核峰值 / USD', r.peakMinor],
    ['仓位总额 / USD', r.grossMinor],
    ['账户现金 / USD', r.cashMinor],
    ['结算现金 / USD', r.settledMinor],
    ['来源可用资金 / USD', r.availableMinor],
    ['核对后资金上限 / USD', r.freeMinor],
  ] as const;
  return (
    <section data-protection={r.status}>
      <h5 role="status">
        {r.status === 'CHECKED' ? t('复核通过，仍须逐笔确认') : t('当前阻止新增提交')}
      </h5>
      {r.issues.map((reason) => (
        <p key={reason}>{t(explanations[reason])}</p>
      ))}
      {r.source && r.expiresAt && (
        <ProtectionStamp
          proof={{ source: r.source, expiresAt: r.expiresAt, revision: r.revision }}
        />
      )}
      {r.receivedAt && <p>{t('账户数据收到时间 · {at}', { at: r.receivedAt })}</p>}
      {r.oldestAt && <p>{t('最早来源时间 · {at}', { at: r.oldestAt })}</p>}
      {r.positionCount !== null && <p>{t('持仓行数 · {count}', { count: r.positionCount })}</p>}
      {r.netMinor !== null && (
        <dl>
          {amounts.map(([label, num]) => (
            <div key={label}>
              <dt>{t(label)}</dt>
              <dd>
                {num === null
                  ? t('未知')
                  : num.startsWith('-')
                    ? '-' + budgetDollars(num.slice(1))
                    : budgetDollars(num)}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
export function ExecutionProtectionReview({
  client,
  policy,
  selectionRevision,
}: {
  client: ApiClient;
  policy: Policy;
  selectionRevision: number;
}): ReactNode {
  const t = useI18n();
  const [grant, setGrant] = useState(false);
  const [report, setReport] = useState<ProtectionReport | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [expired, setExpired] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    const revoke = onBrokerReadChange(() => {
      clear();
      setGrant(false);
    });
    const invalidate = onBrokerReadChange(clear, 'funding-read');
    return () => {
      revoke();
      invalidate();
      request.current?.abort();
    };
  }, [client, selectionRevision, policy.revision]);
  useEffect(() => {
    if (!report?.expiresAt) return;
    const delay = Date.parse(report.expiresAt) - Date.now();
    const timer = setTimeout(
      () => {
        setExpired(true);
        setReport(null);
      },
      Math.max(0, Math.min(3600000, delay)),
    );
    return () => clearTimeout(timer);
  }, [report]);
  function clear(): void {
    request.current?.abort();
    request.current = null;
    setError(null);
    setBusy(false);
    setReport(null);
    setExpired(false);
  }
  async function check(refresh: boolean): Promise<void> {
    if (!grant || busy || request.current) return;
    if (refresh) brokerReadChanged('protection-read');
    const abort = new AbortController();
    request.current = abort;
    setError(null);
    setBusy(true);
    setReport(null);
    setExpired(false);
    try {
      const body = {
        accountId: policy.accountId,
        selectionRevision,
        revision: policy.revision,
        refresh,
        allowedScopes: ['broker', 'portfolio', 'trade'],
      };
      const result = await client.write(
        '/api/execution-budgets/check',
        body,
        ProtectionReportSchema,
        'POST',
        abort.signal,
      );
      if (
        result.accountId !== body.accountId ||
        result.policyRevision !== body.revision ||
        result.selectionRevision !== selectionRevision
      )
        throw new UiInputError('保护复核资料不一致，请重新读取。');
      if (abort.signal.aborted) return;
      if (result.expiresAt && Date.parse(result.expiresAt) <= Date.now()) setExpired(true);
      else setReport(result);
    } catch (failure) {
      if (!abort.signal.aborted) setError(failure);
    } finally {
      if (request.current === abort) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  const title = t('整户保护复核 · {account}', { account: policy.accountId });
  return (
    <section aria-label={title}>
      <h4>{title}</h4>
      <label className="check">
        <input
          name="grantProtection"
          type="checkbox"
          checked={grant}
          onChange={(event) => {
            clear();
            setGrant(event.target.checked);
          }}
        />
        {t('本次允许核对券商只读、持仓和本地订单。刷新将读取并保存快照，更新峰值与触线记录。')}
      </label>
      <div className="actions">
        <button type="button" disabled={!grant || busy} onClick={() => void check(false)}>
          {t('仅查看已复核状态')}
        </button>
        <button type="button" disabled={!grant || busy} onClick={() => void check(true)}>
          {t('刷新并复核账户')}
        </button>
      </div>
      {busy && <p role="status">{t('正在核对整户保护…')}</p>}
      {expired && <p role="status">{t('复核已过期，请刷新账户。')}</p>}
      <ErrorNotice error={error} />
      {grant && report && <ProtectionDetails report={report} />}
      {grant && report?.status === 'CHECKED' && (
        <p>
          {t(
            '如需跟踪资金，在「PAPER 策略资金跟踪」中点「读取本地跟踪记录」，再选择已复核的快照。',
          )}
        </p>
      )}
    </section>
  );
}
