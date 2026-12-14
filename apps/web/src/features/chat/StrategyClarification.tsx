import { useState, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { ApiClient } from '../../shared/api.ts';

import { useI18n } from '../../shared/i18n.tsx';
import { ErrorNotice } from '../../shared/ui.tsx';
import { StrategyParameterSources, fieldLabel } from '../../shared/StrategyParameterSources.tsx';
import { canSaveResearch } from './research-permissions.ts';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import { StrategyReviewSchema } from '../../../../../packages/contracts/src/strategy-clarification.ts';
import './strategy-clarification.css';

export function StrategyClarification({
  client,
  chatId,
  scopes,
  recentQuestion,
  onResult,
}: {
  client: ApiClient;
  chatId?: string;
  scopes: string[];
  recentQuestion?: string;
  onResult: (result: TaskResult) => void;
}): ReactNode {
  const t = useI18n();
  const [turns, setTurns] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [current, setCurrent] = useState<TaskResult | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const data = current?.task === 'design_strategy' ? current.data : null;
  const review = StrategyReviewSchema.safeParse(data?.strategy.review).data;
  const digest = review?.digest;
  const messages = draft.trim() ? [...turns, draft.trim()] : turns;
  const canSave = canSaveResearch(scopes);
  const canCheck =
    messages.length > 0 &&
    messages.length <= 12 &&
    messages.join('').length <= 10000 &&
    scopes.includes('portfolio');
  const canAccept = Boolean(
    digest && !draft.trim() && canSave && review?.count === turns.length && !review?.accepted,
  );
  if (accepted && !canAccept) setAccepted(false);
  function update(text: string): void {
    setAccepted(false);
    setDraft(text);
    setError(null);
  }
  function reset(): void {
    setCurrent(null);
    setTurns([]);
    update('');
  }
  async function run(save: boolean): Promise<void> {
    const intent = messages.at(-1);
    if (
      request.current ||
      !intent ||
      !canCheck ||
      review?.accepted ||
      (save && (!accepted || !canAccept))
    )
      return;
    const controller = new AbortController();
    request.current = controller;
    setError(null);
    setBusy(true);
    setAccepted(false);
    try {
      const result = await client.write(
        '/api/tasks/design_strategy',
        {
          input: {
            intent,
            clarification: {
              previous: messages.slice(0, -1),
              ...(save ? { acceptedReview: digest } : {}),
            },
            previewOnly: !save,
          },
          allowedScopes: scopes,
          ...(chatId ? { chatId } : {}),
        },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setCurrent(result);
      if (result.task !== 'design_strategy' || !result.data || result.status === 'BLOCKED') return;
      setTurns(messages);
      setDraft('');
      if (save && result.data.strategy.persisted === true) onResult(result);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setCurrent(null);
        setError(failure);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (request.current === controller) request.current = null;
    }
  }
  return (
    <details className="strategy-clarification">
      <summary>{t('用自然语言逐轮澄清')}</summary>
      <p className="fine-print">
        {t(
          '逐句写出名称、目标、预算与币种、期限、风险偏好、单仓上限和权重。追加一轮可以更正之前的值。',
        )}
      </p>
      <p className="fine-print">
        {t(
          '用分号或换行分句。期限可写月或年，权重按“代码 百分比 + 代码 百分比”填写。最多 12 轮，共 10000 字符。',
        )}
      </p>
      <p className="fine-print">
        {t('单仓上限和权重也可用小数表示，如 0.55 表示 55%。同组权重请统一单位，总和须为 100%。')}
      </p>
      <p className="fine-print">
        {t('仅本地解析。未识别的语句需修改。切换对话、任务或读取权限会清除未保存的内容。')}
      </p>
      {!canSave && <p className="notice">{t('保存需要开启「私人研究与策略」和「研究写入」。')}</p>}
      {turns.length > 0 && (
        <ol>
          {turns.map((text, index) => (
            <li key={index}>
              <p>{text}</p>
              {!review?.accepted && (
                <button
                  type="button"
                  disabled={busy || !!draft.trim()}
                  onClick={() => {
                    setTurns(turns.slice(0, index));
                    setCurrent(null);
                    update(text);
                  }}
                >
                  {t('编辑本轮并撤回后续补充')}
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
      {data && (
        <div aria-live="polite">
          <StrategyParameterSources value={data.strategy} />
          {data.questions.length > 0 && (
            <ul className="clarification-questions">
              {data.questions.map((q) => (
                <li key={String(q.field)}>
                  {q.field === 'acceptance'
                    ? t('需要本人逐项接受才生效')
                    : q.field === 'clarification'
                      ? t('请修改上方标出的语句')
                      : t('请补充或核对 {field}', { field: fieldLabel(String(q.field), t) })}
                </li>
              ))}
            </ul>
          )}
          {data.violations.length > 0 && (
            <ul role="alert">
              {data.violations.map((v) => (
                <li key={String(v)}>{String(v)}</li>
              ))}
            </ul>
          )}
          {data.researchAllocation?.status === 'READY' && (
            <p>
              {t('预算分配预览')} · {data.researchAllocation.currency}{' '}
              {data.researchAllocation.rows.map((r) => r.symbol + ' ' + r.amount).join(' · ')}
            </p>
          )}
        </div>
      )}
      <ErrorNotice error={error} />
      {current?.status === 'BLOCKED' && (
        <p role="alert">{t('本次未保存，请核对输入与权限并重新预览。')}</p>
      )}
      {review?.accepted ? (
        <p role="status">
          {t('已接受并保存未运行的版本')} · {String(data?.strategy.id)}
        </p>
      ) : (
        <>
          <label>
            {t('描述目标或补充条件')}
            <textarea
              value={draft}
              disabled={busy}
              name="strategyText"
              rows={4}
              maxLength={2000}
              onChange={(e) => update(e.target.value)}
            />
          </label>
          <div className="actions">
            {recentQuestion && recentQuestion.length <= 2000 && (
              <button
                type="button"
                disabled={busy || !!draft.trim()}
                onClick={() => update(recentQuestion)}
              >
                {t('带入上条提问供编辑')}
              </button>
            )}
            <button
              className="primary"
              type="button"
              disabled={busy || !canCheck}
              onClick={() => void run(false)}
            >
              {busy ? t('正在核对…') : t('提取并追问缺项')}
            </button>
          </div>
          {!canCheck && draft.trim() && (
            <p role="status">{t('请核对字数、轮次和私人研究权限。')}</p>
          )}
          {canAccept && (
            <div className="notice">
              <label className="check">
                <input
                  name="acceptStrategyText"
                  type="checkbox"
                  disabled={busy}
                  checked={accepted}
                  onChange={(e) => setAccepted(e.target.checked)}
                />
                {t('我已逐项核对原文、换算和默认值，接受这份研究参数。')}
              </label>
              <button type="button" disabled={busy || !accepted} onClick={() => void run(true)}>
                {t('接受参数并保存未运行版本')}
              </button>
            </div>
          )}
        </>
      )}
      {(turns.length > 0 || draft || current) && (
        <button type="button" onClick={reset} disabled={busy}>
          {t('清空本次澄清')}
        </button>
      )}
    </details>
  );
}
