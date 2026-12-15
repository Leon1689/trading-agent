import { isIbkrPaperAccountId } from '../../../../../packages/contracts/src/account-id.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import type { MessageKey } from '../../shared/messages.ts';
import type { MessageValues } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  ResearchSharePreviewSchema,
  ResearchFollowReportSchema,
  ResearchFollowDraftResultSchema,
  ResearchSourceRefSchema,
} from '../../../../../packages/contracts/src/research-follow.ts';
import type {
  ResearchSharePreview,
  ResearchFollowReport,
  ResearchSourceRef,
} from '../../../../../packages/contracts/src/research-follow.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { downloadBlob } from '../../shared/download.ts';
import { allocationMoney } from '../positions/allocation-input.ts';
import { researchFollowInput } from './research-follow-input.ts';
export function ResearchFollow({
  client,
  source,
  scopes,
}: {
  client: ApiClient;
  source: unknown;
  scopes: string[];
}): ReactNode {
  const t = useI18n();
  const parsed = ResearchSourceRefSchema.safeParse(source);
  if (!parsed.success) return <p>{t('来源版本无法核验，保留原资料；暂不生成分享或跟踪。')}</p>;
  if (!scopes.includes('portfolio')) return <p>{t('研究分享和跟踪需要私人策略资料授权。')}</p>;
  return (
    <Workspace
      key={`${parsed.data.kind}:${parsed.data.id}:${parsed.data.version}:${scopes.join(',')}`}
      client={client}
      source={parsed.data}
      scopes={scopes}
    />
  );
}
function Workspace({
  client,
  source,
  scopes,
}: {
  client: ApiClient;
  source: ResearchSourceRef;
  scopes: string[];
}): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [share, setShare] = useState<ResearchSharePreview | null>(null);
  const [report, setReport] = useState<ResearchFollowReport | null>(null);
  const [shareAccepted, setShareAccepted] = useState(false);
  const [trade, setTrade] = useState(false);
  const [account, setAccount] = useState('');
  const [message, setMessage] = useState<{ key: MessageKey; values: MessageValues } | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function clear(): void {
    request.current?.abort();
    setBusy(false);
    setError(null);
    setReport(null);
    setMessage(null);
    setTrade(false);
    setAccount('');
  }
  async function perform(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await work(controller.signal);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function preview(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    clear();
    await perform(async (signal) => {
      const value = await client.write(
        '/api/research-follow/preview',
        researchFollowInput(form, source, scopes),
        ResearchFollowReportSchema,
        'POST',
        signal,
      );
      if (!signal.aborted) setReport(value);
    });
  }
  async function read(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const id = String(new FormData(event.currentTarget).get('reportId') ?? '').trim();
    clear();
    await perform(async (signal) => {
      const value = await client.write(
        '/api/research-follow/query',
        { id, allowedScopes: scopes },
        ResearchFollowReportSchema,
        'POST',
        signal,
      );
      if (
        value.source.id !== source.id ||
        value.source.kind !== source.kind ||
        value.source.version !== source.version
      )
        throw new UiInputError('报告属于其他来源版本；请进入对应版本查看。');
      if (!signal.aborted) setReport(value);
    });
  }
  return (
    <section aria-label={t('研究分享与比例跟踪')} className="research-follow">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          clear();
          setShare(null);
          setShareAccepted(false);
          setOpen(!open);
        }}
      >
        {open ? t('收起分享与跟踪') : t('研究分享与比例跟踪')}
      </button>
      {open && (
        <>
          <p>
            {t('来源版本')}
            {source.version}
            {t(
              '。分享只导出核对后的研究视图；跟踪是显式快照的差额研究，未配置券商也可计算。默认不发布、不运行策略。',
            )}
          </p>
          <ErrorNotice error={error} />
          {message && <p role="status">{t(message.key, message.values)}</p>}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setShare(null);
              setShareAccepted(false);
              void perform(async (signal) => {
                const value = await client.write(
                  '/api/research-share/preview',
                  { source, allowedScopes: scopes },
                  ResearchSharePreviewSchema,
                  'POST',
                  signal,
                );
                if (!signal.aborted) setShare(value);
              });
            }}
          >
            {t('预览可分享研究视图')}
          </button>
          {share && (
            <section aria-label={t('研究分享预览')}>
              <h4>{share.document.title}</h4>
              <p>
                {t('固定源版本')}
                {share.document.sourceVersion}
                {t('· 未公开 · 不可执行')}
              </p>
              {share.document.weights && (
                <ul>
                  {share.document.weights.map((r) => (
                    <li key={r.symbol}>
                      {r.symbol}：{r.weight}
                    </li>
                  ))}
                </ul>
              )}
              {share.document.rule && <pre>{JSON.stringify(share.document.rule, null, 2)}</pre>}
              {share.document.limitations.map((text) => (
                <p key={text}>{text}</p>
              ))}
              <p>
                {t('内容校验：')}
                {share.contentHash}
              </p>
              <label className="check">
                <input
                  type="checkbox"
                  checked={shareAccepted}
                  onChange={(e) => setShareAccepted(e.target.checked)}
                />
                {t('我已核对以上导出内容，允许保存研究分享文件。')}
              </label>
              <button
                type="button"
                disabled={!shareAccepted || busy}
                onClick={() =>
                  downloadBlob(
                    new Blob([JSON.stringify(share.document, null, 2)], {
                      type: 'application/json',
                    }),
                    'research-share.json',
                  )
                }
              >
                {t('导出研究分享 JSON')}
              </button>
            </section>
          )}
          <h4>{t('按比例核对目标与当前持仓')}</h4>
          <p>
            {t(
              '仅支持明确的USD多头股票整股和0.01%权重；不将事件规则推测成持仓。跟踪比例作用于明确总资金，未分配部分保留现金，预计卖出款不用于买入。',
            )}
          </p>
          <p>
            {t(
              '计算以完整快照为范围：不在来源组合中的股票目标为零，可能出现全部卖出的研究差额。请先核对目标范围；每笔差额仍需单独审阅。',
            )}
          </p>
          {!scopes.includes('compute') && <p>{t('请单独开启确定性计算权限。')}</p>}
          <form
            aria-label={t('比例跟踪研究条件')}
            onChange={clear}
            onSubmit={(e) => {
              void preview(e);
            }}
          >
            <fieldset disabled={busy || !scopes.includes('compute')}>
              <legend>{t('明确研究条件')}</legend>
              <div className="form-grid">
                {[
                  ['capital', t('总研究资金 USD')],
                  ['participation', t('跟踪比例百分比（0.01–100）')],
                  ['reserve', t('保留现金 USD')],
                  ['fee', t('每笔预计费用 USD')],
                  ['minimum', t('最小调整金额 USD')],
                  ['cash', t('当前快照现金 USD')],
                  ['maxAge', t('快照最长有效秒数（1–86400）')],
                  ['asOf', t('快照截至时间 ISO（含时区）')],
                  ['source', t('快照来源说明')],
                ].map(([name, label]) => (
                  <label key={name}>
                    {label}
                    <input name={name} required />
                  </label>
                ))}
              </div>
              <label>
                {t('完整持仓，每行「代码,非负整数股数,单股美元价格」；零持仓目标也须列出')}
                <textarea name="positions" required rows={4} maxLength={30000} />
              </label>
              <label className="check">
                <input name="currencyReviewed" type="checkbox" required />
                {t('我已核对来源和快照均按USD研究，没有自动换汇。')}
              </label>
              <label className="check">
                <input name="complete" type="checkbox" required />
                {t('完整列出仅含多头股票整股的持仓。')}
              </label>
              <label className="check">
                <input name="obligations" type="checkbox" required />
                {t('已核对没有未完成订单、期权、融资或其他资金义务。')}
              </label>
              <button type="submit">{t('计算并保存私有跟踪报告')}</button>
            </fieldset>
          </form>
          <form
            aria-label={t('读取比例跟踪历史')}
            onSubmit={(e) => {
              void read(e);
            }}
          >
            <label>
              {t('已保存报告ID')}
              <input name="reportId" required maxLength={160} />
            </label>
            <button disabled={busy || !scopes.includes('compute')}>{t('读取固定报告')}</button>
          </form>
          {report && (
            <section aria-label={t('比例跟踪差额报告')}>
              <h4>{t('固定比例研究报告')}</h4>
              <p>
                {t('报告')}
                {report.id}
                {t('；来源版本')}
                {report.source.version}
                {t('；数据截至')} {report.configuration.snapshot.asOf}
                {t('；跟踪比例')} {report.configuration.participationBps / 100}%。
              </p>
              <p>
                {t('目标分配 USD')}
                {allocationMoney(report.calculation.allocatedMinor)}
                {t('；未分配 USD')} {allocationMoney(report.calculation.unallocatedMinor)}
                {t('；买入后现有现金 USD')} {allocationMoney(report.calculation.cashAfterBuysMinor)}
                。
              </p>
              <p>
                {t(
                  '用户提供的研究数据，未核验为券商余额；未提交订单。历史报告仍保留旧时点，过期或源版本变化不能转交草稿。',
                )}
              </p>
              <ul aria-label={t('目标与当前持仓')}>
                {report.calculation.targets.map((row) => (
                  <li key={row.symbol}>
                    {row.symbol}
                    {t('：当前')}{' '}
                    {report.configuration.snapshot.positions.find((p) => p.symbol === row.symbol)
                      ?.quantity ?? 0}
                    {t('股；目标')}
                    {row.quantity}
                    {t('股；分配 USD')}
                    {allocationMoney(row.amountMinor)}。
                  </li>
                ))}
              </ul>
              <div className="table-scroll research-follow-table">
                <table>
                  <caption>{t('预计持仓差额')}</caption>
                  <thead>
                    <tr>
                      <th>{t('代码')}</th>
                      <th>{t('方向')}</th>
                      <th>{t('股数')}</th>
                      <th>{t('参考价 USD')}</th>
                      <th>{t('操作')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.calculation.adjustments.map((row) => (
                      <tr key={row.symbol}>
                        <td>{row.symbol}</td>
                        <td>{row.side}</td>
                        <td>{row.quantity}</td>
                        <td>{allocationMoney(row.priceMinor)}</td>
                        <td>
                          <button
                            type="button"
                            disabled={busy || !trade || !isIbkrPaperAccountId(account)}
                            onClick={() => {
                              void perform(async (signal) => {
                                const value = await client.write(
                                  '/api/research-follow/draft',
                                  {
                                    id: report.id,
                                    revision: report.revision,
                                    symbol: row.symbol,
                                    accountId: account,
                                    reviewedSourceAndAccount: true,
                                    allowedScopes: [...new Set([...scopes, 'trade'])],
                                  },
                                  ResearchFollowDraftResultSchema,
                                  'POST',
                                  signal,
                                );
                                if (!signal.aborted)
                                  setMessage({
                                    key: value.reused
                                      ? '草稿 {id} 已存在，请核对原草稿。请在收件箱补齐合约与最新预览，由本人逐笔点击 Human in the loop；未提交订单。'
                                      : '草稿 {id} 已转交。请在收件箱补齐合约与最新预览，由本人逐笔点击 Human in the loop；未提交订单。',
                                    values: { id: value.draftId },
                                  });
                              });
                            }}
                          >
                            {t('转交')}
                            {row.symbol}
                            {t('差额草稿')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {report.calculation.skipped.map((row) => (
                <p key={row.symbol}>
                  {row.symbol}：{row.reason}
                </p>
              ))}
              {!report.calculation.adjustments.length && <p>{t('没有可调整差额；不补造订单。')}</p>}
              <label>
                {t('实际转交的IBKR Paper账户')}
                <input
                  value={account}
                  onChange={(e) => {
                    setAccount(e.target.value);
                    setTrade(false);
                  }}
                  placeholder={t('独立配置的DU账户')}
                />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={trade}
                  disabled={busy}
                  onChange={(e) => setTrade(e.target.checked)}
                />
                {t('已核对上述报告确属此账户，允许逐项创建缺参草稿；不授权订单提交。')}
              </label>
              <p>
                {t(
                  '草稿不自动采用参考价或推断合约，真实市场价格、账户义务与风险仍须重新预览；重复转交返回同一草稿。应用不会读取私有密钥或启用实盘。',
                )}
              </p>
            </section>
          )}
        </>
      )}
    </section>
  );
}
