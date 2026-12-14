import { useEffect, useRef, useState } from 'react';
import type { ReactNode, FormEvent } from 'react';
import { z } from 'zod';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { localAccountViewSchema } from '../../../../../packages/contracts/src/local-paper.ts';
import {
  StrategyLocalMarksSchema,
  StrategyLocalResultSchema,
} from '../../../../../packages/contracts/src/strategy-local-history.ts';
import type { StrategyLocalResult } from '../../../../../packages/contracts/src/strategy-local-history.ts';
import { parseWireJson } from '../../../../../packages/contracts/src/wire-json.ts';
import { exactMinor } from './StrategyHistory.tsx';

export function StrategyLocalCapture({
  client,
  scopes,
  versionId,
}: {
  client: ApiClient;
  scopes: readonly string[];
  versionId: string;
}): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const request = useRef<AbortController | null>(null);
  const [accounts, setAccounts] = useState<{ id: string; revision: number; name: string }[]>([]);
  const [id, setId] = useState('');
  const [text, setText] = useState('');
  const [result, setResult] = useState<StrategyLocalResult | null>(null);
  const account = accounts.find((item) => item.id === id);
  useEffect(() => () => request.current?.abort(), []);
  function invalidate(): void {
    request.current?.abort();
    setPending(false);
    setError(null);
    setResult(null);
  }
  async function perform(operation: 'LIST' | 'PREVIEW' | 'SAVE'): Promise<void> {
    if (pending) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(null);
    try {
      const signal = controller.signal;
      if (operation === 'LIST') {
        setId('');
        setResult(null);
        setAccounts([]);
        const rows = await client.get(
          '/api/local-paper/accounts',
          z.array(localAccountViewSchema),
          signal,
        );
        if (!signal.aborted)
          setAccounts(rows.map(({ id, revision, name }) => ({ id, revision, name })));
        return;
      }
      if (!account) return;
      let valuations;
      try {
        valuations = StrategyLocalMarksSchema.parse(parseWireJson(text));
      } catch {
        throw new UiInputError('请核对收盘估值 JSON 的来源、时点、日期和价格分值。');
      }
      const saving = operation === 'SAVE';
      if (saving && (!result || result.saved)) return;
      const value = await client.write(
        '/api/strategy-research/local/' + (saving ? 'save' : 'preview'),
        {
          allowedScopes: scopes,
          versionId,
          accountId: account.id,
          revision: account.revision,
          valuations,
          ...(saving ? { confirmedDedicatedAccount: true, digest: result?.digest } : {}),
        },
        StrategyLocalResultSchema,
        'POST',
        signal,
      );
      if (
        !signal.aborted &&
        value.record.versionId === versionId &&
        value.accountId === id &&
        value.revision === account.revision &&
        value.saved === saving
      )
        setResult(value);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure);
        setResult(null);
      }
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }
  function save(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    if (new FormData(e.currentTarget).get('dedicated') === 'on') void perform('SAVE');
  }
  return (
    <details
      className="strategy-local-capture"
      onToggle={(event) => {
        const expanded = event.currentTarget.open;
        setOpen(expanded);
        if (!expanded) {
          invalidate();
          setId('');
          setText('');
          setAccounts([]);
        }
      }}
    >
      <summary>{t('从专用本地模拟账户复核此版本')}</summary>
      {open && (
        <>
          <p>
            {t(
              '按本地模拟成交和本人提供的收盘价重建。保存会将整个模拟账户绑定到这个固定版本，混用账户请勿继续。',
            )}
          </p>
          <p>
            {t('固定版本')} {versionId}
          </p>
          <p>
            {t(
              '仅支持 USD 模拟账户。先提供无持仓的期初估值，再提供后续完整收盘价，覆盖全部成交。价格按每股或每份期权报价的整数分填写。',
            )}
          </p>
          <p className="fine-print">{t('格式示例，需替换为自己的数据')}</p>
          <code>
            {JSON.stringify({
              sourceRef: 'REFERENCE-v1',
              asOf: '2026-03-03T00:01:00Z',
              points: [
                { date: '2026-02-01', marks: [] },
                { date: '2026-03-02', marks: [{ symbol: 'TEST', priceCents: 1250 }] },
              ],
            })}
          </code>
          <p>
            <button
              type="button"
              disabled={pending || !scopes.includes('compute')}
              onClick={() => void perform('LIST')}
            >
              {t('读取本地模拟账户')}
            </button>
          </p>
          {!scopes.includes('compute') && <p>{t('请先允许确定性计算。')}</p>}
          <label>
            {t('专用模拟账户')}
            <select
              name="arenaLocalAccount"
              disabled={pending}
              value={id}
              onChange={(e) => {
                invalidate();
                setId(e.target.value);
                setText('');
              }}
            >
              <option value="">{t('请选择本地模拟账户')}</option>
              {accounts.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} · {x.id} · v{x.revision}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('收盘估值 JSON')}
            <textarea
              name="arenaLocalMarks"
              disabled={pending}
              value={text}
              rows={5}
              maxLength={1000000}
              onChange={(e) => {
                invalidate();
                setText(e.target.value);
              }}
            />
          </label>
          <button
            type="button"
            disabled={pending || !account || !text.trim()}
            onClick={() => void perform('PREVIEW')}
          >
            {t('预览重建结果')}
          </button>
          <ErrorNotice error={error} />
          {result && (
            <section>
              <p>
                {result.name} · v{result.version} · {result.accountId} · {result.authority}
              </p>
              <p>
                {result.record.points[0]?.date} — {result.record.points.at(-1)?.date} ·{' '}
                {result.record.trades.length} {t('笔交易 ·')} USD
              </p>
              <ul>
                {result.record.points.map((p) => (
                  <li key={p.date}>
                    {p.date} · {t('期末估值')} {exactMinor(p.valueCents)} · {t('期末现金')}{' '}
                    {exactMinor(p.cashCents)}
                  </li>
                ))}
              </ul>
              <details>
                <summary>{t('核对模拟成交明细')}</summary>
                <ul>
                  {result.record.trades.map((x) => (
                    <li key={x.executionId}>
                      {x.date} · {x.executionId} · {x.symbol} · {x.quantity} · {t('逐笔费用')}{' '}
                      {exactMinor(x.feeCents)} USD
                    </li>
                  ))}
                </ul>
              </details>
              {result.saved ? (
                <p role="status">
                  {t('已保存本地模拟记录。请切换到仿真记录并刷新。')} {result.runId}
                </p>
              ) : (
                <form onSubmit={save} key={result.digest}>
                  <label className="check">
                    <input name="dedicated" type="checkbox" disabled={pending} required />
                    {t('我确认这个账户仅属于此策略版本，已核对全部成交和估值来源。')}
                  </label>
                  {!scopes.includes('researchWrite') && <p>{t('保存前还需允许研究写入。')}</p>}
                  <button type="submit" disabled={pending || !scopes.includes('researchWrite')}>
                    {t('确认归属并保存仿真记录')}
                  </button>
                </form>
              )}
            </section>
          )}
        </>
      )}
    </details>
  );
}
