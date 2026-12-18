import { useState, useEffect, useRef, type ReactNode } from 'react';
import { useI18n } from '../shared/i18n.tsx';

// Fixed, labelled explanation for the static companion. No phone, account or model client.
export function ExampleThread(): ReactNode {
  const t = useI18n();
  const [expanded, setExpanded] = useState(false);
  const end = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (expanded) end.current?.focus({ preventScroll: true });
    if (expanded) end.current?.scrollIntoView({ block: 'nearest' });
  }, [expanded]);
  return (
    <section className="phone-answer example" aria-label={t('示例对话')}>
      <div className="example-badge">{t('对话示例 · 非实时')}</div>
      <p className="phone-question">
        {t('名义成本每股 200 美元，100 股。期权净收入 143 美元后，每股成本是多少？')}
      </p>
      <details className="sample-math">
        <summary>
          <svg
            aria-hidden="true"
            width="17"
            height="17"
            viewBox="0 0 24 24"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.8"
            strokeLinecap="round"
          >
            <rect x="4" y="3" width="16" height="18" rx="4" />
            <path d="M8 8h8M8 13h1m6 0h1M8 17h1m6 0h1" />
          </svg>
          {t('查看示例计算')}
        </summary>
        <p>
          143.00 ÷ 100 = 1.43 USD
          <br />
          200.00 − 1.43 = 198.57 USD
        </p>
      </details>
      <div className="phone-output">
        <p>{t('每股摊薄 1.43 美元，个人实际成本为每股 198.57 美元。')}</p>
      </div>
      <article className="example-price">
        <header>
          <strong>{t('每股成本试算')}</strong>
          <small>{t('示例 · 每股美元')}</small>
        </header>
        <dl>
          <div>
            <dt>{t('名义成本 / 股')}</dt>
            <dd>200.00</dd>
          </div>
          <div>
            <dt>{t('个人实际成本 / 股')}</dt>
            <dd>198.57</dd>
          </div>
        </dl>
      </article>
      {expanded ? (
        <>
          <p className="phone-question">{t('为什么是 143 美元？')}</p>
          <div className="phone-output">
            <p>{t('卖出期权净收 445 美元，买入长期期权净支出 302 美元。两项都已经计入手续费。')}</p>
            <p tabIndex={-1} ref={end}>
              <strong>445.00 − 302.00 = 143.00 USD</strong>
            </p>
          </div>
        </>
      ) : (
        <button className="sample-follow" type="button" onClick={() => setExpanded(true)}>
          {t('为什么是 143 美元？')} <span aria-hidden="true">↗</span>
        </button>
      )}
    </section>
  );
}
