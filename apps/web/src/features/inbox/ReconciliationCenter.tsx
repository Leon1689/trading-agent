import type { MessageKey } from '../../shared/messages.ts';
import { UiInputError } from '../../shared/input-error.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { ExecutionObservationInput } from './ExecutionObservationInput.tsx';
import { CashEvidenceGroup } from './CashEvidenceGroup.tsx';
import { StatementLinkInput } from './StatementLinkInput.tsx';
import type { CashEvidenceInput as CashEvidence } from '../../../../../packages/contracts/src/cash-reconciliation.ts';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { z } from 'zod';
import { ReconciliationDetailSchema } from '../../../../../packages/contracts/src/reconciliation.ts';
import type { ReconciliationDetail } from '../../../../../packages/contracts/src/reconciliation.ts';
import type { ApiClient } from '../../shared/api.ts';
import { AccountsSchema, localizedDisplay } from '../../shared/models.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { ReconciliationDetails } from './ReconciliationDetails.tsx';
import { reconciliationInput } from './reconciliation-input.ts';
const ledgerSchema = z.object({
  ledgerRevision: z.number().int().nonnegative(),
  rows: z.array(z.object({ symbol: z.string() })),
});
const allowedScopes = ['broker', 'ledger'];
function Workspace({
  client,
  summaries,
  onChange,
  reportHint,
}: {
  reportHint: { id: string } | null;
  client: ApiClient;
  summaries: Record<string, unknown>[];
  onChange: () => Promise<void>;
}): ReactNode {
  const t = useI18n();
  const [accounts, setAccounts] = useState<z.infer<typeof AccountsSchema> | null>(null);
  const [ledger, setLedger] = useState<z.infer<typeof ledgerSchema> | null>(null);
  const [accountId, setAccountId] = useState('');
  const [snapshotId, setSnapshotId] = useState('');
  const [cashEvidence, setCashEvidence] = useState<CashEvidence[] | null>([]);
  const [report, setReport] = useState<ReconciliationDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [resolutionMessage, setResolutionMessage] = useState<MessageKey | ''>('');
  const [error, setError] = useState<unknown>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function perform(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      await work(controller.signal);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (request.current === controller) request.current = null;
    }
  }
  async function sources(signal: AbortSignal): Promise<void> {
    const [a, l] = await Promise.all([
      client.get('/api/accounts', AccountsSchema, signal),
      client.get('/api/ledger-bindings', ledgerSchema, signal),
    ]);
    if (signal.aborted) return;
    setAccounts(a);
    setLedger(l);
    setAccountId('');
    setSnapshotId('');
    setCashEvidence([]);
    setReport(null);
  }
  async function detail(id: string, signal: AbortSignal): Promise<void> {
    setReport(null);
    const result = await client.write(
      `/api/reconciliations/${encodeURIComponent(id)}/query`,
      { allowedScopes },
      ReconciliationDetailSchema,
      'POST',
      signal,
    );
    if (!signal.aborted) setReport(result);
  }
  async function create(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await perform(async (signal) => {
      if (!ledger || !accounts) throw new UiInputError('请先读取版本与快照列表。');
      if (cashEvidence === null)
        throw new UiInputError('请完成现金期初参数及CSV，或明确关闭现金核对。');
      if (new Set(cashEvidence.map((row) => row.currency)).size !== cashEvidence.length)
        throw new UiInputError('同一报告内每个币种只能提供一份期初余额和流水。');
      const input = {
        ...reconciliationInput(form, ledger.ledgerRevision, accounts.snapshots),
        ...(cashEvidence.length ? { cashEvidence } : {}),
      };
      setReport(null);
      const next = await client.write(
        '/api/human/reconciliations',
        input,
        ReconciliationDetailSchema,
        'POST',
        signal,
      );
      if (signal.aborted) return;
      setReport(next);
      await onChange();
    });
  }
  async function review(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!report) return;
    const current = report;
    await perform(async (signal) => {
      if (form.get('reviewed') !== 'on')
        throw new UiInputError('请先确认已阅读报告差异与未决事项。');
      const next = await client.write(
        `/api/human/reconciliations/${encodeURIComponent(current.id)}/review`,
        {
          revision: current.revision,
          note: String(form.get('note') ?? '').trim(),
          reviewed: true,
          allowedScopes,
        },
        ReconciliationDetailSchema,
        'POST',
        signal,
      );
      if (signal.aborted) return;
      setReport(next);
      await onChange();
    });
  }
  return (
    <div className="panel" aria-label={t('已授权对账工作区')}>
      <ErrorNotice error={error} />
      {resolutionMessage && <p role="status">{t(resolutionMessage)}</p>}
      {reportHint && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            void perform((signal) => detail(reportHint.id, signal));
          }}
        >
          {t('读取通知关联的报告')}
        </button>
      )}
      <h4>{t('已有固定报告')}</h4>
      {summaries.map((row, index) => (
        <article className="notification" key={String(row.id ?? index)}>
          <p>
            {t('账户')} {localizedDisplay(row.accountId, t)}
            {t('· 报告')}
            {localizedDisplay(row.id, t)} ·{' '}
            {row.status === 'REVIEWED' ? t('已记录复核') : t('待复核')}
            {row.stale === true ? t(' · 源版本已变化') : ''}
            {row.executionConflictCount
              ? t(' · 跨快照成交冲突 {count}', {
                  count: localizedDisplay(row.executionConflictCount, t),
                })
              : ''}
          </p>
          <button
            type="button"
            disabled={busy || typeof row.id !== 'string'}
            onClick={() => {
              if (typeof row.id === 'string')
                void perform((signal) => detail(row.id as string, signal));
            }}
          >
            {t('查看对账差异')}
            {localizedDisplay(row.id, t)}
          </button>
        </article>
      ))}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          void perform(sources);
        }}
      >
        {t('读取可选快照与账本版本')}
      </button>
      {accounts && ledger && (
        <form
          key={accountId}
          onSubmit={(event) => {
            void create(event);
          }}
        >
          <h4>{t('创建固定版本对账报告')}</h4>
          <p>
            {t('账本版本')}
            {ledger.ledgerRevision}
            {t('，标的：')}
            {ledger.rows.map((row) => row.symbol).join('、') || t('无')}
            {t(
              '。可逐笔核对股票、订单、成交与账本，按币种分别提供现金流水。只核对已记录的事件和余额。',
            )}
          </p>
          {accounts.unavailable && (
            <p role="status">
              {t('券商连接不可用：')}
              {accounts.unavailable.code}
              {t('；只使用已保存固定快照。')}
            </p>
          )}
          <div className="form-grid">
            <label>
              {t('对账账户')}
              <select
                name="accountId"
                required
                value={accountId}
                disabled={busy}
                onChange={(event) => {
                  setAccountId(event.target.value);
                  setSnapshotId('');
                  setCashEvidence([]);
                  setReport(null);
                }}
              >
                <option value="">{t('请选择账户')}</option>
                {[
                  ...new Set(
                    accounts.snapshots.flatMap((row) => (row.accountId ? [row.accountId] : [])),
                  ),
                ].map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('对账固定快照')}
              <select
                name="snapshotId"
                required
                disabled={busy}
                value={snapshotId}
                onChange={(event) => {
                  setSnapshotId(event.target.value);
                  setCashEvidence([]);
                  setReport(null);
                }}
              >
                <option value="">{t('请选择固定快照')}</option>
                {accounts.snapshots
                  .filter((row) => row.accountId === accountId)
                  .map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.id} · {localizedDisplay(row.asOf ?? row.receivedAt, t)}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          <label>
            {t('本人核对的映射（每行：账本标的 conid USD）')}
            <textarea
              key={`bindings:${accountId}:${snapshotId}`}
              name="bindings"
              disabled={busy}
              placeholder={t('不填会明确列为未映射，不猜测合约')}
            />
          </label>
          <ExecutionObservationInput
            cashAvailable={cashEvidence?.some((e) => e.events.length > 0) ?? false}
            key={`executions:${accountId}:${snapshotId}`}
            disabled={busy || !accountId || !snapshotId}
          />
          <CashEvidenceGroup
            key={`cash:${accountId}:${snapshotId}`}
            disabled={busy || !accountId || !snapshotId}
            onChange={setCashEvidence}
          />
          <StatementLinkInput
            key={`links:${accountId}:${snapshotId}`}
            disabled={busy || !accountId || !snapshotId}
          />
          <label className="check" key={`confirmation:${accountId}:${snapshotId}`}>
            <input name="accountScopeConfirmed" type="checkbox" required disabled={busy} />
            {t('我已核对所选账户、固定快照与这些合约映射；不会自动改变账本归属')}
          </label>
          <button type="submit" disabled={busy}>
            {t('生成只读对账报告')}
          </button>
        </form>
      )}
      {report && (
        <>
          <ReconciliationDetails
            key={`detail:${report.id}:${report.revision}`}
            report={report}
            resolutionControls={{
              client,
              disabled: busy,
              onApplied: async () => {
                setResolutionMessage(
                  '裁决已记录；原报告保持原样并已过期。请重新生成报告，核对本人选择后的汇总。',
                );
                await perform(async (signal) => {
                  await detail(report.id, signal);
                  if (!signal.aborted) await onChange();
                });
              },
            }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              void perform((signal) => detail(report.id, signal));
            }}
          >
            {t('刷新报告及源版本')}
          </button>
          {!report.stale && !report.review && (
            <form
              key={`review:${report.id}:${report.revision}`}
              onSubmit={(event) => {
                void review(event);
              }}
            >
              <label>
                {t('人工复核意见')}
                <textarea name="note" required maxLength={4000} disabled={busy} />
              </label>
              <label className="check">
                <input type="checkbox" name="reviewed" required disabled={busy} />
                {t('我已阅读差异和未决事项，仅记录复核意见')}
              </label>
              <button type="submit" disabled={busy}>
                {t('记录人工复核')}
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
export function ReconciliationCenter({
  client,
  summaries,
  onChange,
  reportHint = null,
  summariesAvailable = true,
}: {
  reportHint?: { id: string } | null;
  summariesAvailable?: boolean;
  client: ApiClient;
  summaries: Record<string, unknown>[];
  onChange: () => Promise<void>;
}): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  const [permissionClient, setPermissionClient] = useState<ApiClient | null>(null);
  const permission = permissionClient === client;
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!reportHint) return;
    setOpen(true);
    section.current?.focus();
    section.current?.scrollIntoView({ block: 'start' });
  }, [reportHint]);
  return (
    <section ref={section} tabIndex={-1} aria-label={t('对账工作区')}>
      <h3>{t('账户对账')}</h3>
      <p>
        {summariesAvailable ? (
          <>
            {summaries.length}
            {t('份固定报告；复核不等于过账或交易授权。')}
          </>
        ) : (
          t('对账列表暂时不可用。可刷新收件箱，或从冲突通知定位报告。')
        )}
      </p>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setPermissionClient(null);
        }}
      >
        {open ? t('关闭对账工作区') : t('打开对账工作区')}
      </button>
      {open && (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={permission}
              onChange={(event) => setPermissionClient(event.target.checked ? client : null)}
            />
            {t('允许本次读取券商快照与个人账本')}
          </label>
          {permission && (
            <Workspace
              client={client}
              summaries={summariesAvailable ? summaries : []}
              onChange={onChange}
              reportHint={reportHint}
            />
          )}
        </>
      )}
    </section>
  );
}
