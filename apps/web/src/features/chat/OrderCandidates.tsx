import { useI18n } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { OptionContractCandidatesSchema } from '../../../../../packages/contracts/src/option-contracts.ts';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { localizedDisplay, document, documents } from '../../shared/models.ts';
import { ErrorNotice } from '../../shared/ui.tsx';

export function OrderCandidates({
  client,
  initial,
  scopes,
  onResult,
  onOpenOrder,
}: {
  client: ApiClient;
  initial: Extract<TaskResult, { task: 'draft_order' }>;
  scopes: string[];
  onResult(result: TaskResult): void;
  onOpenOrder(): void;
}): ReactNode {
  const t = useI18n();
  const [result, setResult] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const draft = document(result.data?.draft);
  const options = OptionContractCandidatesSchema.safeParse(result.data?.contractCandidates);
  const stocks = Array.isArray(result.data?.contractCandidates)
    ? documents(result.data.contractCandidates)
    : [];
  if (typeof draft.id !== 'string' || typeof draft.revision !== 'number') return null;
  const id = draft.id;
  const revision = draft.revision;
  async function update(input: Record<string, unknown>): Promise<void> {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      const next = await client.write(
        '/api/tasks/draft_order',
        { input: { draftId: id, expectedRevision: revision, ...input }, allowedScopes: scopes },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (next.task !== 'draft_order') throw new UiInputError('订单任务响应类型不匹配。');
      setResult(next);
      onResult(next);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }
  async function selectOption(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!options.success) return;
    const form = new FormData(event.currentTarget);
    if (form.get('reviewed') !== 'on') return;
    const candidate = options.data.contracts.find(
      (item) => String(item.conid) === String(form.get('conid')),
    );
    if (!candidate) {
      setError(new UiInputError('请从当前查询结果明确选择一个合约。'));
      return;
    }
    const multiplier = candidate.multiplier ?? Number(form.get('multiplier'));
    if (!Number.isSafeInteger(multiplier) || multiplier <= 0) {
      setError(new UiInputError('未知乘数不能默认为100，请先向券商核验。'));
      return;
    }
    if (candidate.currency !== null && candidate.currency !== 'USD') {
      setError(new UiInputError('当前模拟下单只支持USD合约，此候选币种不符。'));
      return;
    }
    await update({
      intent: {
        conid: candidate.conid,
        multiplier,
        ...(candidate.currency ? { currency: candidate.currency } : {}),
      },
      prepare: true,
    });
  }
  return (
    <section className="panel" aria-label={t('人工选择券商合约')}>
      <h4>{t('草案 {id} · 精确合约选择', { id })}</h4>
      <ErrorNotice error={error} />
      <p className="fine-print">
        {t(
          '选择合约只补齐未提交草案；服务端仍重新验证券商合约、交割物、账户和预览。这里不能确认下单。',
        )}
      </p>
      {options.success && (
        <>
          <p>
            {options.data.query.symbol} · {options.data.query.expiration} ·{' '}
            {options.data.query.right} {t('· 行权价')} {options.data.query.strike}
            <br />
            {t('来源 IBKR ·')} {options.data.receivedAt}
          </p>
          {options.data.query.underlyingConid === null && (
            <>
              <p>{t('先明确选择期权标的：')}</p>
              <ul>
                {options.data.underlyings.map((item) => (
                  <li key={item.conid}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        void update({
                          intent: {},
                          contractQuery: { underlyingConid: item.conid },
                          prepare: false,
                        });
                      }}
                    >
                      {item.symbol} · {item.description ?? t('说明未知')} {t('· 标的conid')}{' '}
                      {item.conid}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {options.data.contracts.length > 0 ? (
            <form
              onSubmit={(event) => {
                void selectOption(event);
              }}
            >
              <label>
                {t('精确期权合约')}
                <select name="conid" required defaultValue="">
                  <option value="">{t('请核对并选择')}</option>
                  {options.data.contracts.map((item) => (
                    <option key={item.conid} value={item.conid}>
                      {item.symbol} {item.expiration} {item.right} {item.strike} · conid{' '}
                      {item.conid} {t('· 乘数')} {item.multiplier ?? t('未知')} ·{' '}
                      {item.currency ?? t('币种未知')} · {item.tradingClass ?? t('类别未知')}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t('券商未提供乘数时，填写人工已核验乘数')}
                <input name="multiplier" type="number" min="1" step="1" />
              </label>
              <label className="check">
                <input type="checkbox" name="reviewed" required />
                {t('我已核对这一个合约的日期、方向、行权价、乘数和币种；这不是下单确认')}
              </label>
              <button type="submit" disabled={busy}>
                {t('补齐此合约并重新预览')}
              </button>
            </form>
          ) : (
            <p>{t('尚无可以选择的精确期权合约；请补齐查询字段或核对数据连接。')}</p>
          )}
          {options.data.filteredCount > 0 && (
            <p>
              {t('有 {count} 个不完全匹配的候选被排除。', { count: options.data.filteredCount })}
            </p>
          )}
        </>
      )}
      {stocks.length > 0 && (
        <ul>
          {stocks.map((item, index) => (
            <li key={index}>
              {localizedDisplay(item.symbol, t)} · {localizedDisplay(item.description, t)} · conid{' '}
              {localizedDisplay(item.conid, t)}
              <button
                type="button"
                disabled={
                  busy || !Number.isSafeInteger(Number(item.conid)) || Number(item.conid) <= 0
                }
                onClick={() => {
                  void update({ intent: { conid: Number(item.conid) }, prepare: true });
                }}
              >
                {t('选择此股票合约并预览')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" disabled={busy} onClick={onOpenOrder}>
        {t('前往收件箱核对当前草案')}
      </button>
    </section>
  );
}
