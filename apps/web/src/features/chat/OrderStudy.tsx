import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  OrderStudyPageSchema,
  OrderStudyViewSchema,
  type OrderStudyPage,
  type OrderStudyView,
  type OrderStudySpec,
} from '../../../../../packages/contracts/src/order-study.ts';
import { useI18n } from '../../shared/i18n.tsx';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { StudyFields, QuoteFields } from './OrderStudyForm.tsx';
import { StudySummary } from './OrderStudySummary.tsx';
import { studySpec, studyObservation } from './order-study-input.ts';

export function OrderStudy({
  client,
  accountId,
  scopes,
}: {
  client: ApiClient;
  accountId: string;
  scopes: string[];
}): ReactNode {
  const t = useI18n();
  const [account, setAccount] = useState(accountId);
  const [page, setPage] = useState<OrderStudyPage | null>(null);
  const [selected, setSelected] = useState<OrderStudyView | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<OrderStudySpec | null>(null);
  const [ack, setAck] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [nonce, setNonce] = useState(() => crypto.randomUUID());
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  const canRead = ['portfolio', 'compute', 'trade'].every((s) => scopes.includes(s));
  const canWrite = canRead && scopes.includes('researchWrite');
  const allowedScopes = scopes.filter((s) =>
    ['portfolio', 'compute', 'trade', 'researchWrite'].includes(s),
  );
  const access = { accountId: account, allowedScopes };
  const valid = /^DU\d{1,18}$/.test(account);
  function choose(view: OrderStudyView | null, create = false): void {
    setSelected(view);
    setCreating(create);
    setPreview(null);
    setAck(false);
    setCancel(false);
    setError(null);
    setNonce(crypto.randomUUID());
  }
  async function run(
    action: 'query' | 'create' | 'check' | 'cancel',
    offset = 0,
    form?: FormData,
  ): Promise<void> {
    if (current.current || !canRead || !valid) return;
    const controller = new AbortController();
    current.current = controller;
    setBusy(true);
    setError(null);
    try {
      const path = '/api/human/order-studies/' + action;
      if (action === 'query') {
        const rows = await client.write(
          path,
          { ...access, offset },
          OrderStudyPageSchema,
          'POST',
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setPage(rows);
        choose(null);
        return;
      }
      if (!canWrite || (!ack && action !== 'cancel') || (action === 'cancel' && !cancel)) return;
      const r = selected?.record;
      if ((action !== 'create' && !r) || (action !== 'cancel' && !form)) return;
      if (
        action === 'create' &&
        form &&
        (!preview || JSON.stringify(preview) !== JSON.stringify(studySpec(form, account)))
      ) {
        setPreview(null);
        setAck(false);
        return;
      }
      const input =
        action === 'create' && form
          ? {
              ...access,
              spec: preview,
              requestId: nonce,
              acknowledgedStudyOnly: true,
            }
          : {
              ...access,
              id: r?.id,
              revision: r?.revision,
              ...(action === 'check' && r && form
                ? {
                    observation: studyObservation(form, r.spec, nonce),
                    acknowledgedStudyOnly: true,
                  }
                : {}),
            };
      const result = await client.write(
        path,
        input,
        OrderStudyViewSchema,
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted) return;
      choose(result);
      setPage(null);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (current.current === controller) current.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    void run(creating ? 'create' : 'check', 0, new FormData(e.currentTarget));
  }
  const editing = creating || selected?.effectiveState === 'OPEN';
  return (
    <section className="order-study task-form" aria-label={t('条件与多腿演练')}>
      <h3>{t('条件与多腿演练')}</h3>
      <p className="notice">
        {t('仅本机核对。每次只检查你提交的一批报价，不监控、不占用资源、不生成订单或审批。')}
      </p>
      {!canRead ? (
        <p>{t('请在本轮权限中开启私人研究与策略、计算和订单拟定/查询。')}</p>
      ) : (
        <>
          {!canWrite && <p>{t('保存、核对或终止演练还需要研究写入。')}</p>}
          <label>
            {t('模拟账户 DU')}
            <input
              name="studyAccount"
              value={account}
              readOnly={Boolean(accountId)}
              disabled={busy}
              onChange={(e) => {
                setAccount(e.target.value.trim().toUpperCase());
                choose(null);
                setPage(null);
              }}
              placeholder="DU1"
            />
          </label>
          <div className="actions">
            <button type="button" disabled={!valid || busy} onClick={() => void run('query')}>
              {t('读取本地演练')}
            </button>
            <button
              type="button"
              disabled={!valid || !canWrite || busy || creating}
              onClick={() => {
                choose(null, true);
                setPage(null);
              }}
            >
              {t('新建演练')}
            </button>
          </div>
          {page && (
            <div className="study-list">
              {!page.items.length && <p>{t('本页没有演练记录')}</p>}
              {page.items.map(({ record }, i) => (
                <button
                  type="button"
                  key={record.id}
                  disabled={busy}
                  aria-pressed={selected?.record.id === record.id}
                  onClick={() => choose(page.items[i] ?? null)}
                >
                  {record.spec.name} · {record.spec.rule.kind} · v{record.revision}
                </button>
              ))}
              <div className="actions">
                {page.offset > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run('query', page.offset - 10)}
                  >
                    {t('上一页')}
                  </button>
                )}
                {page.hasMore && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run('query', page.offset + 10)}
                  >
                    {t('下一页')}
                  </button>
                )}
              </div>
            </div>
          )}
          {selected && <StudySummary view={selected} />}
          {canWrite && editing && (
            <>
              <form
                key={nonce}
                onSubmit={submit}
                onChange={(e) => {
                  if (e.target instanceof HTMLInputElement && e.target.name === 'ack') return;
                  setAck(false);
                  setPreview(null);
                  setCancel(false);
                }}
              >
                <fieldset disabled={busy}>
                  <legend>{creating ? t('填写条件或组合') : t('手动核对一批报价')}</legend>
                  {creating ? (
                    <StudyFields />
                  ) : (
                    selected && <QuoteFields spec={selected.record.spec} />
                  )}
                  {creating && (
                    <button
                      type="button"
                      onClick={(e) => {
                        const target = e.currentTarget.form;
                        if (!target?.reportValidity()) return;
                        try {
                          setError(null);
                          setPreview(studySpec(new FormData(target), account));
                        } catch (failure) {
                          setError(failure);
                          setPreview(null);
                        }
                      }}
                    >
                      {t('逐腿核对数量')}
                    </button>
                  )}
                  {creating && preview && (
                    <div className="study-preview">
                      <strong>
                        {preview.accountId} · {preview.name} · {preview.rule.kind} ·{' '}
                        {preview.timeInForce}
                      </strong>
                      {(preview.rule.kind === 'COMBO' ? preview.rule.legs : [preview.rule.leg]).map(
                        (l) => (
                          <p key={l.conid}>
                            {l.symbol} · {l.conid} · {l.side} {l.positionEffect} · {preview.units} ×{' '}
                            {l.ratio} = {preview.units * l.ratio}
                            {l.assetClass === 'OPTION' && (
                              <>
                                {' '}
                                · {l.expiration} {l.right} {l.strike} × {l.multiplier}
                              </>
                            )}
                          </p>
                        ),
                      )}
                      {preview.rule.kind === 'COMBO' && (
                        <p>
                          {t(preview.rule.netSide === 'MAX_DEBIT' ? '最多净付' : '最少净收')}{' '}
                          {preview.rule.netLimit} USD × {preview.units}
                        </p>
                      )}
                      <p>
                        {t('总费用')} {preview.fees} USD
                      </p>
                    </div>
                  )}
                  <label className="check">
                    <input
                      type="checkbox"
                      disabled={creating && !preview}
                      name="ack"
                      checked={ack}
                      required={!creating || !!preview}
                      onChange={(e) => {
                        setAck(e.target.checked);
                        setCancel(false);
                      }}
                    />
                    {t('已核对本次输入，仅保存本地演练，不向券商发送。')}
                  </label>
                  <button className="primary" disabled={!ack || busy} type="submit">
                    {creating ? t('保存本地演练') : t('仅核对本次报价')}
                  </button>
                </fieldset>
              </form>
              {selected && (
                <div className="actions">
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={cancel}
                      disabled={busy}
                      onChange={(e) => {
                        setCancel(e.target.checked);
                        setAck(false);
                      }}
                    />
                    {t('确认终止这条本地演练')}
                  </label>
                  <button
                    type="button"
                    disabled={!cancel || busy}
                    onClick={() => void run('cancel')}
                  >
                    {t('终止演练')}
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
      <ErrorNotice error={error} />
    </section>
  );
}
