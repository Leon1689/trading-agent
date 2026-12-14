import { StrategyParameterSources } from '../../shared/StrategyParameterSources.tsx';
import { canSaveResearch, researchReadKey } from './research-permissions.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { StrategyVersionSchema } from '../../../../../packages/contracts/src/trading-library.ts';
import { STRATEGY_TEMPLATES } from '../../../../../packages/contracts/src/strategy-rules.ts';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type {
  TaskResult,
  TradingTaskInput,
} from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { document } from '../../shared/models.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import {
  RuleForm,
  StrategyField,
  StrategySelect,
  StrategyFieldValues,
} from './StrategyTemplates.tsx';
import { buildRevisionInput, revisionDifferences, revisionValues } from './strategy-revision.ts';

export function StrategyRevision({
  value,
  client,
  scopes,
  onSaved,
}: {
  value: unknown;
  client: ApiClient;
  scopes: string[];
  onSaved(id: string): void;
}): ReactNode {
  const t = useI18n();
  const parsed = StrategyVersionSchema.safeParse(value);
  if (!parsed.success) return <p>{t('历史策略格式无法核验，保留原记录，暂不可修订。')}</p>;
  const version = parsed.data;
  if (version.archivedAt) return <p>{t('已归档版本仅供查看，历史回测、订单和成交审计仍保留。')}</p>;
  if (version.isLatest !== true) return <p>{t('正在查看历史版本。请进入最新版本再创建修订。')}</p>;
  if (!['portfolio', ...version.requiredScopes].every((scope) => scopes.includes(scope)))
    return (
      <p>
        {t('修订需要单独允许此策略的全部原权限范围：')}
        {version.requiredScopes.join('、')}。
      </p>
    );
  return (
    <Editor
      key={`${version.id}:${researchReadKey(scopes)}`}
      value={version}
      client={client}
      scopes={scopes}
      onSaved={onSaved}
    />
  );
}

function Editor({
  value,
  client,
  scopes,
  onSaved,
}: {
  value: unknown;
  client: ApiClient;
  scopes: string[];
  onSaved(id: string): void;
}): ReactNode {
  const t = useI18n();
  const version = StrategyVersionSchema.parse(value);
  const values = revisionValues(version);
  const template = STRATEGY_TEMPLATES.find(
    (item) => item.id === document(version.fields.rulePlan).templateId,
  );
  const [preview, setPreview] = useState<{
    input: TradingTaskInput<'design_strategy'>;
    result: TaskResult;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [open, setOpen] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function invalidate(): void {
    request.current?.abort();
    setPreview(null);
    setBusy(false);
    setError(null);
  }
  async function prepare(form: FormData, save: boolean): Promise<void> {
    const controller = new AbortController();
    request.current?.abort();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      const input = buildRevisionInput(version, form);
      if (save && (!preview || JSON.stringify(preview.input) !== JSON.stringify(input)))
        throw new UiInputError('参数已变化，请重新预览并核对差异。');
      const result = await client.write(
        '/api/tasks/design_strategy',
        {
          input: { ...input, previewOnly: !save },
          allowedScopes: scopes,
        },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result.task !== 'design_strategy' || !result.data)
        throw new UiInputError('未取得有效策略结果。');
      const saved = document(result.data.strategy);
      if (save) {
        if (saved.persisted !== true || typeof saved.id !== 'string')
          throw new UiInputError('尚未确认保存，请刷新策略历史核对。');
        setPreview(null);
        onSaved(saved.id);
      } else setPreview({ input, result });
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure);
        setPreview(null);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const button = event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : null;
    await prepare(
      new FormData(event.currentTarget),
      button instanceof HTMLButtonElement && button.value === 'save',
    );
  }
  const data = preview?.result.task === 'design_strategy' ? preview.result.data : null;
  const next = document(data?.strategy);
  const differences = revisionDifferences(version.fields, next.fields, t('未填写'));
  return (
    <section aria-label={t('修订策略版本')}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          invalidate();
          setOpen(!open);
        }}
      >
        {' '}
        {open ? t('关闭修订') : t('编辑并创建新版本')}{' '}
      </button>
      {open && (
        <>
          <p>
            {t('基于版本')} {version.version}{' '}
            {t(
              '修订。保存不会运行或替换既有监控；旧回测与订单继续引用原版本。关闭会清除未保存的修改。',
            )}
          </p>
          <p>
            {t('原参数来源：')}
            {Object.entries(version.parameterSources)
              .map(
                ([key, source]) =>
                  `${key}=${source === 'USER' ? t('本人已核对') : t('尚未接受的提议')}`,
              )
              .join('；')}
          </p>
          <StrategyParameterSources value={version} />
          {template ? (
            <RuleForm
              template={template}
              client={client}
              scopes={scopes}
              onResult={() => undefined}
              initialValues={values}
              onPrepare={prepare}
              onMutate={invalidate}
              canSave={Boolean(preview)}
            />
          ) : version.fields.rulePlan ? (
            <p>{t('历史规则模板不可识别，暂不能编辑。')}</p>
          ) : (
            <StrategyFieldValues.Provider value={values}>
              <form
                onChange={invalidate}
                onSubmit={(event) => {
                  void submit(event);
                }}
              >
                <div className="form-grid">
                  <StrategyField name="intent" label={t('本次修订原因')} />
                  <StrategyField name="name" label={t('策略名称')} />
                  <StrategyField name="objective" label={t('投资目标')} />
                  <StrategyField name="budget" label={t('预算金额')} />
                  <StrategyField name="currency" label={t('预算币种')} />
                  <StrategyField name="horizonMonths" label={t('研究期限（月）')} />
                  <StrategyField name="maxPositionWeight" label={t('单一仓位上限（0至1）')} />
                  <StrategySelect
                    name="riskTolerance"
                    label={t('风险偏好')}
                    values={[
                      ['CONSERVATIVE', t('保守')],
                      ['MODERATE', t('中等')],
                      ['AGGRESSIVE', t('积极')],
                    ]}
                  />
                </div>
                <label>
                  {t('目标权重（每行：代码 小数权重）')}
                  <textarea name="weights" defaultValue={values.weights ?? ''} required />
                </label>
                <label>
                  {t('排除标的（留空表示清空）')}
                  <input name="excludedSymbols" defaultValue={values.excludedSymbols ?? ''} />
                </label>
                <p>{t('以下历史可选条件留空会保留原值；不会把空白自动解释为关闭风险限制。')}</p>
                {(['entryRule', 'exitRule', 'timezone', 'schedule', 'pauseDrawdown'] as const).map(
                  (key) => (
                    <label key={key}>
                      {
                        {
                          entryRule: t('入场条件'),
                          exitRule: t('退出条件'),
                          timezone: t('时区'),
                          schedule: t('检查与执行时点'),
                          pauseDrawdown: t('回撤暂停比例'),
                        }[key]
                      }
                      <input name={key} defaultValue={values[key] ?? ''} />
                    </label>
                  ),
                )}
                <label className="check">
                  <input type="checkbox" name="accepted" />
                  {t('我已逐项核对以上参数，保存仅建立未运行的研究版本。')}
                </label>
                <div className="actions">
                  <button type="submit" value="preview" disabled={busy}>
                    {t('预览修订差异')}
                  </button>
                  <button
                    type="submit"
                    value="save"
                    disabled={busy || !preview || !canSaveResearch(scopes)}
                  >
                    {t('保存新的未运行版本')}
                  </button>
                  {!canSaveResearch(scopes) && (
                    <p className="fine-print">
                      {t('保存需要开启「私人研究与策略」和「研究写入」。')}
                    </p>
                  )}
                </div>
              </form>
            </StrategyFieldValues.Provider>
          )}
          <ErrorNotice error={error} />
          {data && (
            <section aria-label={t('修订差异预览')} aria-live="polite">
              <h5>
                {t('版本')} {version.version}
                {t('→ 新版本预览（尚未保存）')}
              </h5>
              <p>
                {t('保存状态：')}
                {String(next.status)}。
                {differences.length === 0
                  ? t('参数未改变；仍会建立独立版本。')
                  : t('共有 {count} 处参数变化。', { count: differences.length })}
              </p>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>{t('参数')}</th>
                      <th>{t('修改前')}</th>
                      <th>{t('修改后')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {differences.map((row) => (
                      <tr key={row.field}>
                        <td>{row.field}</td>
                        <td>{row.before}</td>
                        <td>{row.after}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.questions.map((question) => (
                <p key={question.field}>{question.question}</p>
              ))}
              {data.violations.map((violation) => (
                <p key={violation}>{violation}</p>
              ))}
            </section>
          )}
        </>
      )}
    </section>
  );
}
