import { useState, useCallback, useEffect, useRef, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  PhoneStateSchema,
  type PhoneState,
  type PhoneCosts as Costs,
  acceptsPhoneReport,
} from '../../../../packages/contracts/src/private-mobile.ts';
import type { Language } from '../../../../packages/contracts/src/language.ts';
import { LanguageProvider, useI18n } from '../shared/i18n.tsx';
import { PhoneBar, useShell } from './shell.tsx';
import { PhoneChat, type ConversationMemory, type ConversationProps } from './PhoneChat.tsx';
import { PhoneCosts } from './PhoneCosts.tsx';
import {
  ClaimedInviteSchema,
  ReceivedCodeSchema,
} from '../../../../packages/contracts/src/phone-push.ts';
import type { AlertHandoff } from './MobilePush.tsx';
import { phonePost } from './client.ts';
import '../shared/taste.css';
import './mobile.css';
import './reply.css';
import { AgentMark } from '../shared/AgentMark.tsx';
import '../features/positions/stock-cost.css';
import './private.css';

const alertHandoff: AlertHandoff = {
  claim: (code, signal) => phonePost('/phone/alerts/invite', { code }, ClaimedInviteSchema, signal),
  deposit: (reply, signal) =>
    phonePost('/phone/alerts/receipt', { reply }, ReceivedCodeSchema, signal),
};
function Linked({
  amounts,
  access,
  refresh,
  overlay,
  resume,
  remember,
}: ConversationProps & {
  overlay: boolean;
  access: Extract<PhoneState, { state: 'LINKED' }>;
  refresh: () => void;
}): ReactNode {
  const t = useI18n();
  const [cost, setCost] = useState(!access.permissions.research);
  return (
    <>
      {access.permissions.research && access.permissions.costs && (
        <nav className="mobile-nav">
          <button
            type="button"
            disabled={!access.permissions.research}
            aria-pressed={!cost}
            onClick={() => setCost(false)}
          >
            {t('对话')}
          </button>
          <button
            type="button"
            disabled={!access.permissions.costs}
            aria-pressed={cost}
            onClick={() => setCost(true)}
          >
            {t('持股成本')}
          </button>
        </nav>
      )}
      {access.permissions.research && (
        <div className="phone-thread" hidden={cost}>
          <PhoneChat
            amounts={amounts}
            resume={resume}
            remember={remember}
            access={access}
            refresh={refresh}
            visible={!cost && !overlay}
          />
        </div>
      )}
      {cost && access.permissions.costs && <PhoneCosts amounts={amounts} />}
    </>
  );
}
function Home({ lang, change }: { lang: Language; change: (value: Language) => void }): ReactNode {
  const t = useI18n();
  const shell = useShell();
  const [memory, setMemory] = useState<ConversationMemory | null>(null);
  const [showCosts, setShowCosts] = useState(true);
  const [overlay, setOverlay] = useState(false);
  const [session, setSession] = useState<PhoneState | null>(null);
  const [error, setError] = useState(false);
  const [working, setWorking] = useState(false);
  const [foreground, setForeground] = useState(!document.hidden);
  const request = useRef<AbortController | null>(null);
  const mutating = useRef(false);
  const versions = useRef<{ linkId: string; revision: number | null } | null>(null);
  const linkId = session?.state === 'LINKED' ? session.linkId : null;
  const scope = session?.state === 'LINKED' ? session.scope : null;
  const accept = useCallback(
    (data: Costs): boolean => {
      if (!linkId || !scope) return false;
      const previous = versions.current?.linkId === linkId ? versions.current.revision : null;
      if (!acceptsPhoneReport(data, scope, previous)) return false;
      versions.current = { linkId, revision: data.revision };
      return true;
    },
    [linkId, scope],
  );
  // A server response can cross the local deadline while the network is slow.
  // Expire the whole view, even without research permission or cached messages.
  const expiresAt = session && session.state !== 'UNPAIRED' ? session.expiresAt : memory?.expiresAt;
  useEffect(() => {
    if (!expiresAt) return;
    const timeout = window.setTimeout(
      () => {
        setMemory(null);
        if (!mutating.current) {
          request.current?.abort();
          setSession({ state: 'UNPAIRED' });
          setOverlay(false);
        }
      },
      Math.max(0, Date.parse(expiresAt) - Date.now()),
    );
    return () => window.clearTimeout(timeout);
  }, [expiresAt]);
  const update = useCallback(async (action: 'state' | 'request' | 'disconnect'): Promise<void> => {
    if (document.hidden || mutating.current) return;
    const ctl = new AbortController();
    request.current?.abort();
    request.current = ctl;
    mutating.current = action !== 'state';
    setWorking(mutating.current);
    try {
      const next = await phonePost(
        action === 'state'
          ? '/phone/state'
          : action === 'request'
            ? '/phone/request'
            : '/phone/disconnect',
        {},
        PhoneStateSchema,
        ctl.signal,
      );
      if (!ctl.signal.aborted && !document.hidden) {
        if (next.state !== 'UNPAIRED' && Date.parse(next.expiresAt) <= Date.now()) {
          setSession({ state: 'UNPAIRED' });
          setMemory(null);
          setError(false);
          return;
        }
        setMemory((prev) =>
          next.state === 'LINKED' &&
          next.permissions.research &&
          prev?.linkId === next.linkId &&
          prev.expiresAt === next.expiresAt
            ? prev
            : null,
        );
        setSession(next);
        setError(false);
      }
    } catch {
      if (!ctl.signal.aborted) {
        setSession(null);
        setMemory(null);
        setError(true);
      }
    } finally {
      if (request.current === ctl) {
        request.current = null;
        mutating.current = false;
        setWorking(false);
      }
    }
  }, []);
  const refresh = useCallback(() => void update('state'), [update]);
  useEffect(() => {
    const leave = (): void => {
      request.current?.abort();
      request.current = null;
      mutating.current = false;
      setWorking(false);
      setSession(null);
      setForeground(false);
      setOverlay(false);
    };
    const enter = (): void => {
      if (!document.hidden) {
        setForeground(true);
        refresh();
      }
    };
    const change = (): void => (document.hidden ? leave() : enter());
    const failed = (): void => {
      leave();
      setMemory(null);
      setError(true);
      setForeground(true);
    };
    window.addEventListener('offline', failed);
    window.addEventListener('online', enter);
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', enter);
    document.addEventListener('visibilitychange', change);
    refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden && !request.current) refresh();
    }, 4000);
    return () => {
      request.current?.abort();
      window.clearInterval(timer);
      window.removeEventListener('offline', failed);
      window.removeEventListener('online', enter);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', enter);
      document.removeEventListener('visibilitychange', change);
    };
  }, [refresh]);
  return (
    <>
      <PhoneBar
        exchange={alertHandoff}
        lang={lang}
        change={change}
        shell={shell}
        onOverlay={setOverlay}
      >
        {session?.state === 'LINKED' && (
          <>
            <p>
              {t('配对有效至')} {new Date(session.expiresAt).toLocaleString()}
            </p>
            {session.permissions.research && (
              <p>DeepSeek · {t('本次还可提问 {count} 次', { count: session.remaining })}</p>
            )}
          </>
        )}
        {session && session.state !== 'UNPAIRED' && (
          <button
            type="button"
            className="plain"
            disabled={working}
            onClick={() => {
              setOverlay(false);
              setMemory(null);
              setSession(null);
              void update('disconnect');
            }}
          >
            {t('退出手机连接')}
          </button>
        )}
      </PhoneBar>
      <main className="phone-thread">
        {foreground && (
          <>
            {error && (
              <div className="connect-panel">
                <p role="alert">
                  {t('连接中断或已撤权，已隐藏旧数据。请检查私人网络和电脑工作台。')}
                </p>
                <button onClick={refresh}>{t('核对连接状态')}</button>
              </div>
            )}
            {!error && !session && <p role="status">{t('正在处理，请稍候…')}</p>}
            {session?.state === 'UNPAIRED' && (
              <section className="connect-panel">
                <AgentMark />
                <button type="button" disabled={working} onClick={() => void update('request')}>
                  {t('申请连接我的工作台')}
                </button>
              </section>
            )}
            {session?.state === 'PENDING' && (
              <section className="connect-panel">
                <h2>{t('在电脑收件箱输入配对码')}</h2>
                <output className="digits">{session.code}</output>
                <small>{new Date(session.expiresAt).toLocaleTimeString()}</small>
              </section>
            )}
            {session?.state === 'LINKED' && (
              <Linked
                amounts={{ visible: showCosts, setVisible: setShowCosts, accept }}
                resume={memory}
                remember={setMemory}
                key={session.linkId}
                access={session}
                refresh={refresh}
                overlay={overlay}
              />
            )}
          </>
        )}
      </main>
    </>
  );
}
function App(): ReactNode {
  const [lang, change] = useState<Language>('zh');
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
  }, [lang]);
  return (
    <LanguageProvider language={lang}>
      <Home lang={lang} change={change} />
    </LanguageProvider>
  );
}
const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
