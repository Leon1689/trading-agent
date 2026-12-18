import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { OrderStudyView } from '../../../../../packages/contracts/src/order-study.ts';
import type { ApiClient } from '../../shared/api.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { ErrorNotice } from '../../shared/ui.tsx';
import { studyRules, type StudyRules } from './study-rules.ts';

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
          {t('只读查询各腿的 IBKR 规则')}
        </button>
      )}
      <ErrorNotice error={problem} />
      {rows.length > 0 && (
        <>
          <ul>
            {rows.map(({ symbol, checkedAt, observation: o }) => (
              <li key={o.conid}>
                <strong>
                  {symbol} · {o.conid} · {o.side === 'BUY' ? t('买入方向') : t('卖出方向')}
                </strong>
                <p>
                  {t('券商报告的订单类型')} · {o.types.join(' / ') || t('未报告')}
                </p>
                <p>
                  {t('有效期（单独报告）')} · {o.timeInForce.join(' / ') || t('未报告')}
                  {!o.timeInForce.includes(spec.timeInForce) && (
                    <>
                      {' '}
                      · {t('未见计划有效期')} {spec.timeInForce}
                    </>
                  )}
                </p>
                <time className="fine-print" dateTime={checkedAt}>
                  IBKR PAPER · {checkedAt}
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
