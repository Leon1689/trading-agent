import { useI18n } from '../../../shared/i18n.tsx';
import { UiInputError } from '../../../shared/input-error.ts';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { TaskResultSchema } from '../../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../../shared/api.ts';
import { TaskCard } from '../../../shared/task-cards.tsx';
import { ErrorNotice } from '../../../shared/ui.tsx';
import {
  PredictionReferenceSchema,
  predictionDetailInput,
  predictionFollowup,
} from './prediction-context.ts';
import type { PredictionReference } from './prediction-context.ts';

import { PredictionNavigation, usePredictionNavigation } from './prediction-navigation-context.ts';

/** The parent keys this provider by chat/account/scope. A switch cancels requests and selections. */
export function PredictionNavigationProvider({
  client,
  scopes,
  chatId,
  disabled,
  onCompose,
  children,
}: {
  client: ApiClient;
  scopes: string[];
  chatId?: string;
  disabled: boolean;
  onCompose: (text: string) => void;
  children: ReactNode;
}): ReactNode {
  const [reference, setReference] = useState<PredictionReference | null>(null);
  const [result, setResult] = useState<TaskResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const allowed = scopes.includes('predict') && !disabled;
  useEffect(() => () => request.current?.abort(), []);
  function close(): void {
    request.current?.abort();
    request.current = null;
    setReference(null);
    setResult(null);
    setError(null);
    setBusy(false);
  }
  async function open(value: PredictionReference): Promise<void> {
    if (!allowed) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setResult(null);
    setError(null);
    setBusy(true);
    try {
      const selected = PredictionReferenceSchema.parse(value);
      setReference(selected);
      const next = await client.write(
        '/api/tasks/research_prediction',
        {
          input: predictionDetailInput(selected),
          allowedScopes: ['predict'],
          ...(chatId ? { chatId } : {}),
        },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (next.task !== 'research_prediction')
        throw new UiInputError('返回的任务类型与预测研究不符。');
      if (!controller.signal.aborted) setResult(next);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <PredictionNavigation.Provider
      value={{
        allowed,
        busy,
        reference,
        result,
        error,
        open: (value) => {
          void open(value);
        },
        close,
        compose: (value, question) => {
          if (allowed) onCompose(predictionFollowup(value, question));
        },
        client,
        scopes,
      }}
    >
      {children}
    </PredictionNavigation.Provider>
  );
}

export function PredictionFocusPanel(): ReactNode {
  const t = useI18n();
  const navigation = usePredictionNavigation();
  const [error, setError] = useState<unknown>(null);
  if (!navigation?.reference) return null;
  const { reference, result } = navigation;
  function compose(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setError(null);
    try {
      navigation!.compose(
        reference!,
        String(new FormData(event.currentTarget).get('question') ?? ''),
      );
    } catch (failure) {
      setError(failure);
    }
  }
  return (
    <section className="result-section" aria-label={t('选定预测事件与追问')}>
      <h3>{t('选定预测结果')}</h3>
      <p>
        {t('{platform} · {id} · {title} · 结果{index}：{label}', {
          platform: reference.platform,
          id: reference.id,
          title: reference.title,
          index: reference.outcomeIndex + 1,
          label: reference.outcomeLabel,
        })}
      </p>
      <p className="fine-print">
        {t(
          '这是所选来源记录的固定引用；最新结算规则和结果标签需再次核对。相同标题的其他平台事件不会合并。',
        )}
      </p>
      <button type="button" onClick={navigation.close}>
        {t('关闭选定研究')}
      </button>
      <button
        type="button"
        disabled={navigation.busy || !navigation.allowed}
        onClick={() => navigation.open(reference)}
      >
        {t('刷新选定结果')}
      </button>
      {navigation.busy && <p role="status">{t('正在读取选定结果与盘口…')}</p>}
      <ErrorNotice error={navigation.error} />
      {result && <TaskCard result={result} client={navigation.client} scopes={['predict']} />}
      <form key={JSON.stringify(reference)} onSubmit={compose}>
        <label>
          {t('对此结果继续追问')}
          <textarea
            name="question"
            required
            maxLength={4000}
            placeholder={t('例如：结算条件有哪些歧义，哪些信息尚未核实？')}
          />
        </label>
        <button type="submit" disabled={!navigation.allowed}>
          {t('带上下文加入对话草稿')}
        </button>
      </form>
      <ErrorNotice error={error} />
      <p className="fine-print">
        {t('仅填写可编辑草稿，不自动发送模型请求。市场价格不是客观概率，研究不会下注。')}
      </p>
    </section>
  );
}
