import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { OrderStudyView } from '../../../../../packages/contracts/src/order-study.ts';
import type { ApiClient } from '../../shared/api.ts';
import { useI18n, useDisplayTimeZone, useLanguageLocale } from '../../shared/i18n.tsx';
import { ErrorNotice } from '../../shared/ui.tsx';
import { studyRules, missingStudyTypes, type StudyRules } from './study-rules.ts';

const names = {
  limit: '限价单',
  market: '市价单',
  stop: '止损单',
  stop_limit: '止损限价单',
  trailing_stop: '跟踪止损单',
  trailing_stop_limit: '跟踪止损限价单',
  mit: '触价市价单（MIT）',
  lit: '触价限价单（LIT）',
} as const;
export function StudyRuleRead({
  view,
  client,
  accountId,
  revision,
  scopes,
}: {
  view: OrderStudyView;
  client: ApiClient;
  accountId: string;
  revision?: number;
  scopes: readonly string[];
}): ReactNode {
  const t = useI18n();
  const locale = useLanguageLocale();
  const timeZone = useDisplayTimeZone();
  const instant = (value: string): string =>
    new Date(value).toLocaleString(locale, {
      timeZone,
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short',
    });
  const [rows, setRows] = useState<StudyRules[]>([]);
  const [problem, setProblem] = useState<unknown>(null);
  const [pending, setPending] = useState('');
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const spec = view.record.spec;
  if (
    !revision ||
    spec.accountId !== accountId ||
    !['broker', 'compute', 'market', 'portfolio', 'trade'].every((k) => scopes.includes(k))
  )
    return null;
  const selection = { accountId, revision };
  function stop(): void {
    active.current?.abort();
    active.current = null;
    setPending('');
    setRows([]);
  }
  async function load(): Promise<void> {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setProblem(null);
    setRows([]);
    try {
      const result = await studyRules(client, spec, selection, scopes, controller.signal, (i, n) =>
        setPending(i + ' / ' + n),
      );
      if (!controller.signal.aborted) setRows(result);
    } catch (e) {
      if (!controller.signal.aborted) setProblem(e);
    } finally {
      if (active.current === controller) {
        active.current = null;
        setPending('');
      }
    }
  }
  return (
    <section className="study-rule-read" aria-label={t('逐腿查询')} aria-busy={!!pending}>
      {pending ? (
        <>
          <span role="status">
            {t('正在核对合约')} {pending}
          </span>{' '}
          <button type="button" onClick={stop}>
            {t('停止查询')}
          </button>
        </>
      ) : (
        <button type="button" onClick={() => void load()}>
          {spec.rule.kind === 'PRICE_CONDITION'
            ? t('只读核对合约和参考股票')
            : t('只读查询各腿的 IBKR 规则')}
        </button>
      )}
      <ErrorNotice error={problem} />
      {rows.length > 0 && (
        <>
          {rows[0]?.reference && (
            <p className="study-reference">
              <strong>
                {t('已核对参考股票')} · {rows[0].reference.symbol} · {rows[0].reference.conid}
              </strong>
              <br />
              <time className="fine-print" dateTime={rows[0].reference.checkedAt}>
                IBKR PAPER · {instant(rows[0].reference.checkedAt)}
              </time>
            </p>
          )}
          <ul>
            {rows.map(({ symbol, checkedAt, observation: o }) => (
              <li key={o.conid}>
                <strong>
                  {symbol} · {o.conid} · {o.side === 'BUY' ? t('买入方向') : t('卖出方向')}
                </strong>
                <p>
                  {t('券商报告的订单类型')} ·{' '}
                  {o.types.map((code) => t(names[code])).join(' / ') || t('未报告')}
                </p>
                <p>
                  {t('有效期（单独报告）')} · {o.timeInForce.join(' / ') || t('未报告')}
                </p>
                {!o.timeInForce.includes(spec.timeInForce) && (
                  <p className="study-gap">
                    {t('未见计划有效期')} {spec.timeInForce}
                  </p>
                )}
                {missingStudyTypes(spec.rule, o).map((code) => (
                  <p key={code} className="study-gap">
                    {t('未报告对应类型')} · {t(names[code])}
                  </p>
                ))}
                <time className="fine-print" dateTime={checkedAt}>
                  IBKR PAPER · {instant(checkedAt)}
                </time>
              </li>
            ))}
          </ul>
          <p className="fine-print">
            {t('单腿记录不证明条件触发、OCO 或组合兼容。未拆单，未授权交易。')}
          </p>
        </>
      )}
    </section>
  );
}
