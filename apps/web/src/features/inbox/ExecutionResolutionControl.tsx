import { UiInputError } from '../../shared/input-error.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  ExecutionResolutionPreviewSchema,
  ExecutionResolutionRecordSchema,
} from '../../../../../packages/contracts/src/execution-resolutions.ts';
import type { ExecutionResolutionPreview } from '../../../../../packages/contracts/src/execution-resolutions.ts';
import type { ExecutionObservationReportDto } from '../../../../../packages/contracts/src/execution-observations.ts';
import type { StatementObservationItemDto } from '../../../../../packages/contracts/src/statement-observation.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
const allowedScopes = ['broker', 'ledger'];
export interface ResolutionControls {
  client: ApiClient;
  disabled: boolean;
  onApplied(): Promise<void>;
}
export function ExecutionResolutionControl({
  item,
  reportId,
  reportRevision,
  controls,
}: {
  item: ExecutionObservationReportDto['items'][number] | StatementObservationItemDto;
  reportId: string;
  reportRevision: number;
  controls: ResolutionControls;
}): ReactNode {
  const t = useI18n();
  const [preview, setPreview] = useState<ExecutionResolutionPreview | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [clock, setClock] = useState(Date.now());
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!preview) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [preview]);
  async function prepare(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || controls.disabled || request.current) return;
    const form = new FormData(event.currentTarget);
    const selected = String(form.get('selected') ?? '');
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setPreview(null);
    setAccepted(false);
    try {
      const action = selected === 'REVOKE' ? 'REVOKE' : 'SELECT';
      const selectedFingerprint = action === 'REVOKE' ? null : selected;
      const next = await controls.client.write(
        '/api/human/execution-resolutions/preview',
        {
          reportId,
          reportRevision,
          key: item.key,
          observationRevision: item.revision,
          resolutionRevision: item.resolution?.revision ?? 0,
          action,
          selectedFingerprint,
          note: String(form.get('note') ?? '').trim(),
          allowedScopes,
        },
        ExecutionResolutionPreviewSchema,
        'POST',
        controller.signal,
      );
      if (
        next.reportId !== reportId ||
        next.reportRevision !== reportRevision ||
        next.observation.key !== item.key ||
        next.observation.revision !== item.revision ||
        JSON.stringify(next.observation.identity) !== JSON.stringify(item.identity) ||
        JSON.stringify(next.observation.variants) !== JSON.stringify(item.variants) ||
        next.note !== String(form.get('note') ?? '').trim() ||
        next.action !== action ||
        next.selectedFingerprint !== selectedFingerprint
      )
        throw new UiInputError('裁决预览与当前报告不一致，请刷新重新核对。');
      if (!controller.signal.aborted) {
        setClock(Date.now());
        setPreview(next);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (request.current === controller) request.current = null;
    }
  }
  async function apply(): Promise<void> {
    if (
      !preview ||
      !accepted ||
      busy ||
      controls.disabled ||
      request.current ||
      Date.now() >= Date.parse(preview.expiresAt)
    )
      return;
    const current = preview;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setAccepted(false);
    try {
      await controls.client.write(
        '/api/human/execution-resolutions/apply',
        { id: current.id, digest: current.digest, humanReviewed: true, allowedScopes },
        ExecutionResolutionRecordSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setPreview(null);
        await controls.onApplied();
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        setPreview(null);
        setError(failure);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (request.current === controller) request.current = null;
    }
  }
  const isCash = 'submitted' in item;
  const selected = preview?.observation.variants.find(
    (variant) => variant.fingerprint === preview.selectedFingerprint,
  );
  const expired = preview !== null && clock >= Date.parse(preview.expiresAt);
  return (
    <section aria-label={isCash ? t('人工裁决现金流水版本') : t('人工裁决成交版本')}>
      <h5>{isCash ? t('人工裁决现金流水版本') : t('人工裁决成交版本')}</h5>
      <p>
        {t(
          '选择只影响此声明范围的新对账报告，不证明券商事实、不修改原快照或账本，也不执行订单。新增观测使旧选择失效；撤销后恢复未决。',
        )}
      </p>
      <form
        onSubmit={(event) => {
          void prepare(event);
        }}
        onInput={() => {
          setPreview(null);
          setAccepted(false);
        }}
      >
        <fieldset disabled={busy || controls.disabled}>
          <label>
            {t('选择采用的原始版本或撤销')}
            <select name="selected" required defaultValue="">
              <option value="">{t('请逐项核对后选择')}</option>
              {item.variants.map((variant, index) => (
                <option key={variant.fingerprint} value={variant.fingerprint}>
                  {t('版本')}
                  {index + 1} · {variant.fingerprint}
                </option>
              ))}
              {item.resolution?.action === 'SELECT' && (
                <option value="REVOKE">{t('撤销已有选择，恢复未决')}</option>
              )}
            </select>
          </label>
          <label>
            {t('裁决依据与原始来源')}
            <textarea name="note" required maxLength={2000} />
          </label>
          <button type="submit">{t('预览裁决差异')}</button>
        </fieldset>
      </form>
      <ErrorNotice error={error} />
      {preview && (
        <section
          className="notice"
          aria-label={isCash ? t('待确认的现金裁决') : t('待确认的成交裁决')}
        >
          <p>
            {t('账户')} {preview.observation.identity.accountId}
            {'eventId' in preview.observation.identity ? (
              <>
                {' '}
                · {preview.observation.identity.currency} · {t('现金流水编号')}{' '}
                {preview.observation.identity.eventId}
              </>
            ) : (
              <>
                {t('· 成交')} {preview.observation.identity.executionId}
              </>
            )}
            {t('· 登记版本')}
            {preview.observation.revision}
          </p>
          <p>
            {t('此前选择：')}
            {preview.prior?.selectedFingerprint ?? t('未选择')}
            {t('· 裁决版本')} {preview.prior?.revision ?? 0}
          </p>
          <p>
            {t('本次操作：')}
            {preview.action === 'SELECT' ? t('选择版本') : t('撤销选择')} ·{' '}
            {preview.selectedFingerprint ?? t('恢复未决')}
          </p>
          {selected && (
            <dl>
              {Object.entries(selected.facts).map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{value === null ? t('未知') : String(value)}</dd>
                </div>
              ))}
            </dl>
          )}
          <p>
            {t('依据：')}
            {preview.note}
          </p>
          <p>
            {t('预览有效至')}
            {preview.expiresAt}；
            {expired ? t('已过期，请重新预览') : t('五分钟内仍须通过服务器版本复核')}。
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={accepted}
              disabled={busy || expired || controls.disabled}
              onChange={(event) => setAccepted(event.target.checked)}
            />
            {t('我已核对全部版本和来源，确认仅保存本次裁决；不会过账或下单')}
          </label>
          <button
            type="button"
            disabled={!accepted || busy || expired || controls.disabled}
            onClick={() => {
              void apply();
            }}
          >
            {t('本人确认保存裁决')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setPreview(null);
              setAccepted(false);
            }}
          >
            {t('取消本次裁决预览')}
          </button>
        </section>
      )}
    </section>
  );
}
