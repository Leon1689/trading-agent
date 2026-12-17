import { useState, useRef, useEffect, type ReactNode } from 'react';
import {
  PhoneTurnSchema,
  type PhoneTurn,
  type PhoneState,
} from '../../../../packages/contracts/src/private-mobile.ts';
import { ReplyText } from '../features/chat/ReplyText.tsx';
import { QuestionBox, Starters } from './Composer.tsx';
import { ReadAloud } from '../features/voice/ReadAloud.tsx';
import { useI18n } from '../shared/i18n.tsx';
import { PhoneCosts } from './PhoneCosts.tsx';
import { phonePost } from './client.ts';

type Active = Extract<PhoneState, { state: 'LINKED' }>;
const running = (v: PhoneTurn): boolean => v.state === 'RUNNING' || v.state === 'QUEUED';
function Answer({ answer, visible }: { visible: boolean; answer: PhoneTurn }): ReactNode {
  const t = useI18n();
  const labels = { STARTED: '工具正在运行', DONE: '工具已完成', FAILED: '工具调用未成功' } as const;
  return (
    <section className="phone-answer">
      <p className="phone-question">{answer.question}</p>
      {answer.tools.map((item, i) => (
        <small key={i}>
          {t(labels[item.state])} · {item.task}
        </small>
      ))}
      {answer.text && (
        <div className="phone-output">
          <ReplyText answer={answer.text} />
        </div>
      )}
      {running(answer) && <p role="status">{t('正在核对工具和结果…')}</p>}
      {!running(answer) && answer.state !== 'COMPLETED' && (
        <p role="alert">{t('本轮未正常完成。请先在电脑核对，没有自动重发。')}</p>
      )}
      {answer.truncated && <p>{t('本页仅展示部分结果，请在电脑查看完整记录。')}</p>}
      {(answer.sources.length > 0 || answer.warnings.length > 0) && (
        <details>
          <summary>{t('查看依据与缺项')}</summary>
          {answer.sources.map((s, i) => (
            <p key={i}>
              {s.label} · {s.source ?? '—'} · {s.asOf ?? t('时点未知')}
            </p>
          ))}
          {answer.warnings.map((s, i) => (
            <p key={i}>{s}</p>
          ))}
        </details>
      )}
      {answer.state === 'COMPLETED' && answer.text && (
        <ReadAloud disabled={!visible} text={answer.text} />
      )}
    </section>
  );
}
// In-memory only. The parent reveals this after rechecking the same device grant.
// Do not keep costs, permissions, transport responses or any pending action here.
export interface ConversationMemory {
  linkId: string;
  text: string;
  turns: PhoneTurn[];
  expiresAt: string;
}
export interface ConversationProps {
  resume: ConversationMemory | null;
  remember: (value: ConversationMemory) => void;
}
export function PhoneChat({
  access,
  refresh,
  visible,
  resume,
  remember,
}: ConversationProps & {
  visible: boolean;
  access: Active;
  refresh: () => void;
}): ReactNode {
  const t = useI18n();
  const prior =
    resume?.linkId === access.linkId && resume.expiresAt === access.expiresAt ? resume : null;
  const [draft, setDraft] = useState(prior?.text ?? '');
  const [history, setHistory] = useState<PhoneTurn[]>(prior?.turns ?? []);
  useEffect(() => {
    remember({ linkId: access.linkId, expiresAt: access.expiresAt, text: draft, turns: history });
  }, [remember, access.linkId, access.expiresAt, draft, history]);
  const [pending, setPending] = useState(access.current);
  const [uncertain, setUncertain] = useState(false);
  const [sending, setSending] = useState(false);
  const lock = useRef(false);
  const active = useRef<AbortController | null>(null);
  const latest = history.at(-1);
  const busy = !!pending || sending;
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!pending || uncertain || sending) return;
    const ctl = new AbortController();
    let timer: number | undefined;
    const load = async (): Promise<void> => {
      try {
        const result = await phonePost(
          '/phone/result',
          { requestId: pending },
          PhoneTurnSchema,
          ctl.signal,
        );
        if (result.requestId !== pending) throw new Error('MISMATCH');
        if (ctl.signal.aborted) return;
        setHistory((prev) =>
          [...prev.filter((turn) => turn.requestId !== pending), result].slice(-12),
        );
        if (running(result)) timer = window.setTimeout(() => void load(), 1000);
        else {
          setPending(null);
          refresh();
        }
      } catch {
        if (!ctl.signal.aborted) setUncertain(true);
      }
    };
    void load();
    return () => {
      ctl.abort();
      window.clearTimeout(timer);
    };
  }, [pending, uncertain, sending, refresh]);
  const canSend = !busy && access.remaining > 0 && (!latest || latest.state === 'COMPLETED');
  async function ask(): Promise<void> {
    if (!canSend || !draft.trim() || lock.current || draft.length > 8000) return;
    lock.current = true;
    const ctl = new AbortController();
    active.current = ctl;
    const requestId = crypto.randomUUID();
    setSending(true);
    setPending(requestId);
    const message = draft.trim();
    setDraft('');
    try {
      const turn = await phonePost(
        '/phone/ask',
        { requestId, message, consent: 'ASK_MY_RESEARCH_AGENT' },
        PhoneTurnSchema,
        ctl.signal,
      );
      if (ctl.signal.aborted) return;
      if (turn.requestId !== requestId || turn.question !== message) throw new Error('MISMATCH');
      setHistory((prev) => [...prev, turn].slice(-12));
      refresh();
    } catch {
      if (!ctl.signal.aborted) setUncertain(true);
    } finally {
      lock.current = false;
      if (!ctl.signal.aborted) setSending(false);
    }
  }
  const scroll = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    const el = scroll.current;
    if (el && visible && (follow.current || sending)) el.scrollTop = el.scrollHeight;
  }, [latest, visible, sending]);
  const sym =
    latest?.state === 'COMPLETED' && latest.symbols.length === 1 ? latest.symbols[0] : undefined;
  return (
    <>
      <div
        className="thread-scroll"
        ref={scroll}
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 80;
        }}
      >
        {!history.length && !draft.trim() && !busy && <Starters onPick={setDraft} />}
        {history.map((v) => (
          <Answer key={v.requestId} answer={v} visible={visible} />
        ))}
        {sending && <p role="status">{t('正在核对工具和结果…')}</p>}
        {visible && sym && access.permissions.costs && <PhoneCosts key={sym} symbol={sym} inline />}
        {uncertain && (
          <div role="alert">
            <p>{t('连接状态未知，未重复发送。请先查回结果。')}</p>
            <button onClick={() => setUncertain(false)}>{t('查回本轮')}</button>
          </div>
        )}
        {!busy && access.remaining === 0 && <p role="status">{t('提问次数已用完')}</p>}
      </div>
      <QuestionBox
        value={draft}
        update={setDraft}
        disabled={!visible || busy}
        canSend={canSend}
        send={() => {
          follow.current = true;
          void ask();
        }}
      />
    </>
  );
}
