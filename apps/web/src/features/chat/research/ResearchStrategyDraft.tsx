import { canSaveResearch, researchReadKey } from '../research-permissions.ts';
import { UiInputError } from '../../../shared/input-error.ts';
import { useI18n } from '../../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { TaskResultSchema } from '../../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../../packages/contracts/src/trading-tasks.ts';
import type { ResearchReference } from '../../../../../../packages/contracts/src/research-origin.ts';
import type { ApiClient } from '../../../shared/api.ts';
import { document, localizedDisplay } from '../../../shared/models.ts';
import { ErrorNotice } from '../../../shared/ui.tsx';
import { buildResearchStrategyInput, researchReferences } from './research-origin.ts';
import { ResearchOriginView } from './ResearchOriginView.tsx';

import type { Translate } from '../../../shared/i18n.tsx';
import type { MessageKey } from '../../../shared/messages.ts';

const fields = [
  '策略名称',
  '投资目标',
  '预算金额',
  '预算币种',
  '风险偏好',
  '研究期限（月）',
  '单一仓位上限',
  '标的与权重',
  '时区',
  '检查与交易时点',
] as const satisfies readonly MessageKey[];
/** Localize only messages produced by the strategy service. Issuer text,
 * entered assumptions and the snapshot keep their original language. */
export function researchNote(text: string, t: Translate): string {
  if (
    text === '请将研究条件进一步映射到可验证的规则模板；当前仅为未运行的研究草案。' ||
    text ===
      '研究来源与观点按引用快照保留，尚未独立核验；来源文字、结算条件和个人假设不构成可执行信号或下单授权。'
  )
    return t(text);
  const key = fields.find((field) => text === '请明确' + field + '；不会代入默认投资参数。');
  return key ? t('请明确 {field}，不会代入投资参数。', { field: t(key) }) : text;
}
export function ResearchReferenceDraft({
  reference,
  client,
  scopes,
  chatId,
}: {
  reference: ResearchReference;
  client: ApiClient;
  scopes: readonly string[];
  chatId?: string;
}): ReactNode {
  const t = useI18n();
  const [result, setResult] = useState<TaskResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const preview = useRef<ReturnType<typeof buildResearchStrategyInput> | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const permitted = scopes.includes('portfolio');
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || !permitted) return;
    const submitter = event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : null;
    const save = submitter instanceof HTMLButtonElement && submitter.value === 'save';
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      const input = buildResearchStrategyInput(reference, new FormData(event.currentTarget), false);
      if (save && (!preview.current || JSON.stringify(preview.current) !== JSON.stringify(input)))
        throw new UiInputError('参数已改变，请先重新预览再保存。');
      const value = await client.write(
        '/api/tasks/design_strategy',
        {
          ...(chatId ? { chatId } : {}),
          input: { ...input, previewOnly: !save },
          allowedScopes: scopes,
        },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setResult(value);
      preview.current = !save && value.status !== 'BLOCKED' ? input : null;
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const strategy = document(document(result?.data).strategy);
  const rawViolations = document(result?.data).violations;
  const violations = Array.isArray(rawViolations) ? rawViolations : [];
  return (
    <form
      className="task-form"
      onSubmit={(event) => {
        void submit(event);
      }}
      onChange={() => {
        preview.current = null;
        setResult(null);
        setError(null);
      }}
    >
      <h5>{reference.title}</h5>
      <p className="fine-print">
        {reference.provider ?? t('来源未知')} · {reference.asOf ?? t('源时点未知')}
        {t('· 来源条件：')}
        {reference.sourceConditions ?? t('尚未提供')}
      </p>
      <p>
        {t(
          '先写明自己的假设与条件，再逐项澄清资金、时间与风险。空白参数会返回待办，不代入默认。保存仅建立未运行版本。',
        )}
      </p>
      {!permitted && <p className="notice">{t('请单独允许“私人研究与策略”后生成草案。')}</p>}
      <fieldset disabled={busy || !permitted}>
        <label>
          {t('策略研究问题')}
          <input name="intent" required maxLength={10000} />
        </label>
        <label>
          {t('我的研究假设')}
          <textarea name="hypothesis" required maxLength={2000} />
        </label>
        <label>
          {t('待验证触发条件')}
          <textarea name="activationCondition" required maxLength={4000} />
        </label>
        <div className="form-grid">
          <label>
            {t('策略名称')}
            <input name="name" maxLength={120} />
          </label>
          <label>
            {t('投资目标')}
            <input name="objective" maxLength={2000} />
          </label>
          <label>
            {t('预算')}
            <input name="budget" type="number" step="any" min="0" />
          </label>
          <label>
            {t('预算币种')}
            <input name="currency" placeholder={t('由你填写，如 USD')} />
          </label>
          <label>
            {t('风险偏好')}
            <select name="riskTolerance" defaultValue="">
              <option value="">{t('尚未明确')}</option>
              <option value="CONSERVATIVE">{t('保守')}</option>
              <option value="MODERATE">{t('中等')}</option>
              <option value="AGGRESSIVE">{t('积极')}</option>
            </select>
          </label>
          <label>
            {t('研究期限（月）')}
            <input name="horizonMonths" type="number" min="1" max="600" />
          </label>
          <label>
            {t('单一仓位上限（0至1）')}
            <input name="maxPositionWeight" type="number" step="any" min="0" max="1" />
          </label>
          <label>
            {t('标的与权重')}
            <input name="weights" placeholder={t('标的 小数权重；多只用逗号分隔')} />
          </label>
          <label>
            {t('时区')}
            <input name="timezone" placeholder={t('IANA时区，如 America/New_York')} />
          </label>
          <label>
            {t('检查与交易时点')}
            <input name="schedule" placeholder={t('写明检查和拟定交易的时间，不自动运行')} />
          </label>
        </div>
        <div className="actions">
          <button type="submit" value="preview">
            {t('预览事件策略与缺项')}
          </button>
          <button
            type="submit"
            value="save"
            disabled={!preview.current || !canSaveResearch(scopes)}
          >
            {t('保存当前未运行草案')}
          </button>
          {!canSaveResearch(scopes) && (
            <p className="fine-print">{t('保存需要开启「私人研究与策略」和「研究写入」。')}</p>
          )}
        </div>
      </fieldset>
      <ErrorNotice error={error} />
      {busy && <p role="status">{t('正在核对研究草案…')}</p>}
      {result && (
        <section aria-live="polite" aria-label={t('事件策略草案结果')}>
          <p>
            {strategy.persisted === true ? t('已保存未运行草案') : t('仅预览 · 未保存')} ·{' '}
            {localizedDisplay(strategy.status, t)}
          </p>
          {strategy.persisted === true && (
            <p>
              {t('版本')} {localizedDisplay(strategy.version, t)} · ID{' '}
              {localizedDisplay(strategy.id, t)}
              {t('。可在资料与策略版本中回读。')}
            </p>
          )}
          <ResearchOriginView value={document(strategy.fields).researchOrigin} />
          <ul>
            {result.missing.map((item, index) => (
              <li key={index}>{researchNote(item.reason, t)}</li>
            ))}
          </ul>
          {violations.length > 0 && (
            <p className="notice">
              {t('参数需修正：')}
              {violations.map((value) => localizedDisplay(value, t)).join(' · ')}
            </p>
          )}
          {result.warnings.map((warning, index) => (
            <p className="fine-print" key={index}>
              {researchNote(warning, t)}
            </p>
          ))}
          <p>{t('未启动监控，未创建订单；任何交易仍需单独到收件箱人工确认。')}</p>
        </section>
      )}
    </form>
  );
}

export function ResearchStrategyDraft({
  result,
  client,
  scopes,
}: {
  result: TaskResult;
  client: ApiClient;
  scopes: readonly string[];
}): ReactNode {
  const t = useI18n();
  const references = researchReferences(result);
  const [selected, setSelected] = useState('');
  const reference = selected ? references[Number(selected)] : undefined;
  if (!references.length) return null;
  return (
    <details className="research-strategy-draft">
      <summary>{t('从本次事件或观点建立策略草案')}</summary>
      <label>
        {t('选择引用来源')}
        <select value={selected} onChange={(event) => setSelected(event.target.value)}>
          <option value="">{t('请明确选择，不合并同名事件')}</option>
          {references.map((item, index) => (
            <option key={index} value={index}>
              {item.kind} · {item.provider ?? t('来源未知')} · {item.title}
            </option>
          ))}
        </select>
      </label>
      {reference && (
        <ResearchReferenceDraft
          key={`${result.taskId}:${selected}:${researchReadKey(scopes)}`}
          reference={reference}
          client={client}
          scopes={scopes}
        />
      )}
    </details>
  );
}
