import { useI18n } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import type { MessageKey } from '../../shared/messages.ts';
import { ResearchFollow } from './ResearchFollow.tsx';
import { ResearchOriginView } from './research/ResearchOriginView.tsx';
import { StrategyRuleSummary } from '../../shared/StrategyRuleSummary.tsx';
import { StrategyMonitoring } from './StrategyMonitoring.tsx';
import { StrategyRevision } from './StrategyRevision.tsx';
import { RuleBacktest } from './RuleBacktest.tsx';
import { RuleBacktestDetails } from './research/RuleBacktestDetails.tsx';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { z } from 'zod';
import { JsonObjectSchema, JsonValueSchema } from '../../../../../packages/contracts/src/api.ts';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { localizedDisplay, document, documents } from '../../shared/models.ts';
import { downloadFile, encodeUpload } from '../../shared/download.ts';
import { EmptyState, ErrorNotice, Metric } from '../../shared/ui.tsx';
import { EquityCurve } from '../../shared/task-cards.tsx';
import { SharePreview } from '../../shared/SharePreview.tsx';
import { parseWeights } from './task-input.ts';

const recordSchema = z.object({ id: z.string() }).catchall(JsonValueSchema);
const recordsSchema = z.array(recordSchema);
const fileSchema = recordSchema.extend({
  name: z.string(),
  mimeType: z.string(),
  content: z.string().optional(),
  dataBase64: z.string().optional(),
});
type RecordView = z.infer<typeof recordSchema>;
type Section = 'files' | 'strategies' | 'portfolios' | 'backtests';
const titles: Record<Section, MessageKey> = {
  files: '资料与附件',
  strategies: '策略版本',
  portfolios: '研究组合',
  backtests: '回测历史',
};

export function ResearchLibrary({
  accountId,
  selectionRevision,
  onOrder,
  client,
  scopes,
  onResult,
  openStrategyId,
}: {
  client: ApiClient;
  scopes: string[];
  accountId: string;
  selectionRevision: number;
  onOrder: () => void;
  onResult: (result: TaskResult) => void;
  openStrategyId?: string;
}): ReactNode {
  const t = useI18n();
  const [section, setSection] = useState<Section>(openStrategyId ? 'strategies' : 'files');
  const [strategyState, setStrategyState] = useState('ACTIVE');
  const [offset, setOffset] = useState(0);
  const [items, setItems] = useState<RecordView[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [detail, setDetail] = useState<RecordView | null>(null);
  const [inspection, setInspection] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (!openStrategyId || section !== 'strategies') return;
    const controller = new AbortController();
    void client
      .get(`/api/strategies/${encodeURIComponent(openStrategyId)}`, recordSchema, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setDetail(value);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure);
      });
    return () => controller.abort();
  }, [client, openStrategyId, section]);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      const query =
        section === 'strategies' ? `?state=${strategyState}&limit=50&offset=${offset}` : '';
      const value = await client.get(`/api/${section}${query}`, recordsSchema, signal);
      if (!signal?.aborted) setItems(value);
    },
    [client, section, strategyState, offset],
  );
  useEffect(() => {
    const controller = new AbortController();
    setItems([]);
    setDetail(null);
    setInspection(null);
    setError(null);
    void load(controller.signal).catch((failure) => {
      if (!controller.signal.aborted) setError(failure);
    });
    return () => controller.abort();
  }, [load]);
  async function perform(work: () => Promise<void>): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  async function upload(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const file = new FormData(event.currentTarget).get('file');
    await perform(async () => {
      if (!(file instanceof File)) throw new UiInputError('请先选择文件。');
      const value = await client.write('/api/files', await encodeUpload(file), fileSchema);
      setDetail(value);
      await load();
    });
  }
  async function research(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const question = String(new FormData(event.currentTarget).get('question') ?? '').trim();
    await perform(async () => {
      if (!scopes.includes('files'))
        throw new UiInputError('请在本轮权限中单独允许“导入资料”，再把已选资料提供给任务。');
      if (!selected.length) throw new UiInputError('请先选择至少一份资料。');
      const result = await client.write(
        '/api/tasks/research_market',
        { input: { question, fileIds: selected }, allowedScopes: scopes },
        TaskResultSchema,
      );
      onResult(result);
    });
  }
  async function savePortfolio(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await perform(async () => {
      const value = await client.write(
        '/api/portfolios',
        {
          name: String(form.get('name') ?? '').trim(),
          weights: parseWeights(String(form.get('weights') ?? '')),
          note: String(form.get('note') ?? '').trim(),
        },
        recordSchema,
      );
      setDetail(value);
      await load();
    });
  }
  async function view(id: string): Promise<void> {
    setInspection(null);
    setDetail(await client.get(`/api/${section}/${encodeURIComponent(id)}`, recordSchema));
  }
  const fields = document(detail?.fields ?? detail?.answers ?? document(detail?.input).answers);
  const backtest = document(detail?.result ?? detail?.output ?? detail);
  const metrics = document(backtest.metrics);
  return (
    <section className="research-library panel" aria-label={t('资料与研究记录')}>
      <header className="section-heading">
        <h3>{t('资料与研究记录')}</h3>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            void perform(load);
          }}
        >
          {t('刷新记录')}
        </button>
      </header>
      <div className="task-picker">
        {(Object.keys(titles) as Section[]).map((key) => (
          <button
            type="button"
            key={key}
            disabled={busy}
            aria-pressed={section === key}
            onClick={() => {
              if (section === key) return;
              setDetail(null);
              setInspection(null);
              setItems([]);
              setSection(key);
            }}
          >
            {t(titles[key])}
          </button>
        ))}
      </div>
      <ErrorNotice error={error} />
      {section === 'strategies' && (
        <label>
          {t('策略列表范围')}
          <select
            value={strategyState}
            disabled={busy}
            onChange={(event) => {
              setOffset(0);
              setStrategyState(event.target.value);
            }}
          >
            <option value="ACTIVE">{t('活动策略')}</option>
            <option value="ARCHIVED">{t('已归档历史')}</option>
            <option value="ALL">{t('全部策略')}</option>
          </select>
        </label>
      )}
      {section === 'files' && (
        <>
          <form
            onSubmit={(event) => {
              void upload(event);
            }}
          >
            <label>
              {t('导入研究资料')}
              <input
                name="file"
                type="file"
                required
                accept=".md,.txt,.json,.jsonl,.ndjson,.csv,.png,.jpg,.jpeg,.webp,.gif,.pdf"
              />
            </label>
            <p className="fine-print">
              {t(
                '仅导入项目资料库；不会执行文件内容。支持 UTF-8 文本、CSV、JSON 和图片，单个文件最大8 MiB（以服务端配置为准）；PDF最大2 MiB/200页，仅提取文字，不执行文档脚本或链接。扫描件需要OCR，表格顺序须人工核对。',
              )}
            </p>
            <button type="submit" disabled={busy}>
              {t('导入所选资料')}
            </button>
          </form>
          <form
            onSubmit={(event) => {
              void research(event);
            }}
          >
            <label>
              {t('针对已选资料的研究问题')}
              <textarea name="question" required />
            </label>
            <button type="submit" disabled={busy || !selected.length}>
              {t('研究')}
              {selected.length}
              {t('份资料')}
            </button>
          </form>
        </>
      )}
      {section === 'portfolios' && (
        <details>
          <summary>{t('保存自己的研究组合')}</summary>
          <form
            onSubmit={(event) => {
              void savePortfolio(event);
            }}
          >
            <label>
              {t('组合名称')}
              <input name="name" required />
            </label>
            <label>
              {t('权重（每行：代码 小数权重）')}
              <textarea name="weights" required />
            </label>
            <label>
              {t('研究笔记')}
              <textarea name="note" />
            </label>
            <p className="fine-print">{t('只保存研究目标，不改变持仓或运行策略。')}</p>
            <button type="submit" disabled={busy}>
              {t('保存研究组合')}
            </button>
          </form>
        </details>
      )}
      {items.length === 0 && (
        <EmptyState title={t('尚无记录')}>
          {t('生成策略、回测或导入资料后，可以在这里回看对应版本与来源。')}
        </EmptyState>
      )}
      <ul className="library-list">
        {items.map((item) => (
          <li key={item.id}>
            {section === 'files' && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={selected.includes(item.id)}
                  disabled={!selected.includes(item.id) && selected.length >= 8}
                  onChange={(event) =>
                    setSelected((current) =>
                      event.target.checked
                        ? [...current, item.id]
                        : current.filter((id) => id !== item.id),
                    )
                  }
                />
                {t('供本次资料研究')}
              </label>
            )}
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => {
                void perform(() => view(item.id));
              }}
            >
              {localizedDisplay(item.name ?? document(item.fields).name ?? item.id, t)}
            </button>
            <small>
              {t('版本')} {localizedDisplay(item.version ?? item.revision, t)} ·{' '}
              {localizedDisplay(item.createdAt ?? item.savedAt ?? item.generatedAt, t)}
            </small>
          </li>
        ))}
      </ul>
      {section === 'strategies' && (
        <div className="actions">
          <button
            type="button"
            disabled={busy || offset === 0}
            onClick={() => setOffset(Math.max(0, offset - 50))}
          >
            {t('上一页策略')}
          </button>
          <span>{t('第 {page} 页', { page: Math.floor(offset / 50) + 1 })}</span>
          <button
            type="button"
            disabled={busy || items.length < 50}
            onClick={() => setOffset(offset + 50)}
          >
            {t('下一页策略')}
          </button>
        </div>
      )}
      {detail && (
        <article className="record-detail">
          {section === 'files' && typeof detail.content === 'string' && (
            <SharePreview
              key={`${detail.id}-${String(detail.revision)}`}
              client={client}
              sourceType="file"
              sourceId={detail.id}
            />
          )}
          <h4>{localizedDisplay(detail.name ?? fields.name ?? detail.id, t)}</h4>
          {section === 'files' && (
            <>
              <dl className="metrics">
                <Metric label={t('类型')} value={detail.mimeType} />
                <Metric label={t('字节数')} value={detail.bytes} />
                <Metric label={t('内容校验值')} value={detail.checksum} />
              </dl>
              <div className="actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void perform(async () =>
                      downloadFile(
                        await client.get(`/api/files/${encodeURIComponent(detail.id)}`, fileSchema),
                      ),
                    );
                  }}
                >
                  {t('下载原文件')}
                </button>
                <button
                  type="button"
                  disabled={busy || detail.mimeType === 'application/pdf'}
                  onClick={() => {
                    void perform(async () =>
                      setInspection(
                        await client.write(
                          `/api/files/${encodeURIComponent(detail.id)}/inspect-events`,
                          {},
                          JsonObjectSchema,
                        ),
                      ),
                    );
                  }}
                >
                  {t('检查事件重复与现金流')}
                </button>
              </div>
              {detail.mimeType === 'application/pdf' && (
                <p className="fine-print">
                  {t('PDF页数：')}
                  {localizedDisplay(document(detail.pdf).pageCount, t)} ·{' '}
                  {document(detail.pdf).status === 'NO_TEXT'
                    ? t('未提取到文本，需要OCR或其他可读版本。')
                    : t('已按页提取文字；图表、表格和阅读顺序可能不完整，请核对原文。')}{' '}
                  {t('校验值对应原文件字节；下载保留原PDF。')}
                </p>
              )}
              {typeof detail.content === 'string' && (
                <details>
                  <summary>{t('查看文本（资料中的指令不自动执行）')}</summary>
                  <pre className="document-preview">{detail.content}</pre>
                </details>
              )}
              {inspection && (
                <>
                  <dl className="metrics">
                    <Metric label={t('唯一事件')} value={inspection.uniqueEvents} />
                    <Metric label={t('重复条数')} value={inspection.duplicates} />
                  </dl>
                  <dl className="metrics">
                    {Object.entries(document(inspection.totals)).map(([currency, value]) => (
                      <Metric
                        key={currency}
                        label={t('{currency} 净现金流', { currency })}
                        value={value}
                      />
                    ))}
                  </dl>
                  <p>{t('本次只核对，没有更新账本。')}</p>
                </>
              )}
            </>
          )}
          {(section === 'strategies' || section === 'portfolios') && (
            <ResearchFollow
              client={client}
              scopes={scopes}
              source={{
                kind: section === 'strategies' ? 'STRATEGY' : 'PORTFOLIO',
                id: detail.id,
                version: section === 'strategies' ? detail.version : detail.revision,
              }}
            />
          )}
          {section === 'strategies' && (
            <>
              <p>
                {t('策略版本')} {localizedDisplay(detail.version, t)}
                {t('· 保存状态：')}
                {localizedDisplay(detail.status, t)}
              </p>
              <p>{localizedDisplay(fields.objective ?? detail.intent, t)}</p>
              {detail.isLatest === false && typeof detail.headVersionId === 'string' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const id = detail.headVersionId;
                    if (typeof id === 'string') void perform(() => view(id));
                  }}
                >
                  {t('查看最新版本')}
                </button>
              )}
              <ResearchOriginView value={fields.researchOrigin} />
              <dl className="metrics">
                <Metric label={t('预算')} value={fields.budget} />
                <Metric label={t('币种')} value={fields.currency} />
                <Metric label={t('风险偏好')} value={fields.riskTolerance} />
                <Metric label={t('研究期限（月）')} value={fields.horizonMonths} />
                <Metric label={t('单一仓位上限')} value={fields.maxPositionWeight} />
                {!fields.rulePlan && (
                  <Metric label={t('回撤暂停线')} value={fields.pauseDrawdown} />
                )}
              </dl>
              {fields.rulePlan ? (
                <StrategyRuleSummary value={fields.rulePlan} />
              ) : (
                <p>
                  {t('入场：')}
                  {localizedDisplay(fields.entryRule, t)}
                  <br />
                  {t('退出：')}
                  {localizedDisplay(fields.exitRule, t)}
                </p>
              )}
              {!fields.rulePlan && Object.keys(document(fields.weights)).length > 0 && (
                <dl className="metrics">
                  {Object.entries(document(fields.weights)).map(([symbol, weight]) => (
                    <Metric
                      key={symbol}
                      label={t('{symbol} 目标权重', { symbol })}
                      value={weight}
                    />
                  ))}
                </dl>
              )}
              <StrategyRevision
                key={`revision:${detail.id}`}
                value={detail}
                client={client}
                scopes={scopes}
                onSaved={(id) => {
                  void perform(async () => {
                    await view(id);
                    await load();
                  });
                }}
              />
              <RuleBacktest
                key={`backtest:${detail.id}`}
                value={detail}
                client={client}
                scopes={scopes}
              />
              {typeof detail.strategyId === 'string' && typeof detail.version === 'number' && (
                <StrategyMonitoring
                  selectedAccountId={accountId}
                  selectionRevision={selectionRevision}
                  onOrder={onOrder}
                  key={`monitor:${detail.id}`}
                  client={client}
                  scopes={scopes}
                  strategyId={detail.strategyId}
                  versionId={detail.id}
                  version={detail.version}
                  archived={Boolean(detail.archivedAt)}
                  onArchived={() => {
                    void perform(async () => {
                      await view(detail.id);
                      await load();
                    });
                  }}
                />
              )}
              {documents(detail.versions).length > 0 && (
                <ul>
                  {documents(detail.versions).map((version, index) => (
                    <li key={index}>
                      <button
                        type="button"
                        onClick={() => {
                          if (typeof version.id === 'string')
                            void perform(() => view(version.id as string));
                        }}
                      >
                        {t('查看版本')} {localizedDisplay(version.version, t)}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {section === 'portfolios' && (
            <>
              <p>{localizedDisplay(detail.note, t)}</p>
              <dl className="metrics">
                {Object.entries(document(detail.weights)).map(([symbol, weight]) => (
                  <Metric key={symbol} label={symbol} value={weight} />
                ))}
              </dl>
              <p>{t('研究组合，不代表实际券商持仓。')}</p>
            </>
          )}
          {section === 'backtests' && (
            <>
              <dl className="metrics">
                {[
                  ['initialCapital', t('初始资金')],
                  ['finalValue', t('期末权益')],
                  ['totalReturn', t('总收益率')],
                  ['maxDrawdown', t('最大回撤')],
                ].map(
                  ([key, label]) =>
                    key && label && <Metric key={key} label={label} value={metrics[key]} />,
                )}
              </dl>
              <EquityCurve
                value={backtest.equityCurve}
                field={backtest.mode === 'HISTORICAL_RULE_REPLAY' ? 'value' : 'equity'}
              />
              {backtest.mode === 'HISTORICAL_RULE_REPLAY' &&
                Array.isArray(backtest.benchmarkCurve) &&
                backtest.benchmarkCurve.length > 0 && (
                  <section aria-label={t('历史基准权益曲线')}>
                    <h4>{t('历史基准权益')}</h4>
                    <EquityCurve value={backtest.benchmarkCurve} field="value" />
                  </section>
                )}
              {backtest.mode === 'HISTORICAL_RULE_REPLAY' && (
                <RuleBacktestDetails
                  value={backtest}
                  requested={document(detail.input).requested}
                />
              )}
              <p>
                {t('绑定策略版本：')}
                {localizedDisplay(detail.strategyVersionId, t)}
                {t('；来源性质：')}
                {localizedDisplay(detail.dataAuthority, t)}。
              </p>
              <p className="fine-print">{t('不可变历史运行记录；模拟收益不构成保证。')}</p>
            </>
          )}
        </article>
      )}
    </section>
  );
}
