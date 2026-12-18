import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../shared/i18n.tsx';
import type { MessageKey } from '../shared/messages.ts';
import { parseInvite, sameSender, sealSubscription } from './pairing.ts';

type Props = { standalone: boolean; registration: ServiceWorkerRegistration | null };
export function MobilePush({ standalone, registration }: Props): ReactNode {
  const t = useI18n();
  const [invite, setInvite] = useState('');
  const [reply, setReply] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [note, setNote] = useState<MessageKey | null>(null);
  const [active, setActive] = useState(false);
  const generation = useRef(0);
  // The invitation on the computer lasts at most five minutes. The static page
  // has no access to that clock, so apply a local upper bound too. Only the
  // desktop can decide whether a receipt is still valid.
  const deadline = useRef(0);
  const timeout = useRef<number | undefined>(undefined);
  function clearDeadline(): void {
    deadline.current = 0;
    window.clearTimeout(timeout.current);
  }
  function expired(): boolean {
    if (!deadline.current || Date.now() < deadline.current) return false;
    clearDeadline();
    generation.current++;
    setWaiting(false);
    setInvite('');
    setReply('');
    setNote('请重新复制电脑配对码。');
    return true;
  }
  function beginDeadline(): void {
    clearDeadline();
    deadline.current = Date.now() + 300000;
    timeout.current = window.setTimeout(expired, 300000);
  }
  const manager = standalone && registration?.pushManager;
  useEffect(() => {
    const rev = ++generation.current;
    if (manager)
      void manager
        .getSubscription()
        .then((s) => {
          if (rev === generation.current) setActive(Boolean(s));
        })
        .catch(() => {
          if (rev === generation.current) setNote('暂时无法订阅 Apple 通知。');
        });
    const reset = (): void => {
      clearDeadline();
      generation.current++;
      setInvite('');
      setReply('');
      setNote(null);
      setWaiting(false);
    };
    const sync = (): void => {
      expired();
    };
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pagehide', reset);
    return () => {
      generation.current++;
      clearDeadline();
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pagehide', reset);
    };
  }, [manager]);
  async function subscribe(): Promise<void> {
    if (!manager || waiting || expired()) return;
    const code = invite.trim();
    let key;
    try {
      key = parseInvite(code).vapid;
    } catch {
      setNote('配对码无效，请从本机收件箱重新复制。');
      return;
    }
    const rev = ++generation.current;
    setWaiting(true);
    setReply('');
    setNote(null);
    try {
      // iOS requires a direct gesture. There is no permission request at page load.
      const permission = await Notification.requestPermission();
      if (rev !== generation.current || expired()) return;
      if (permission !== 'granted') {
        setNote('系统未允许通知，请在手机设置中核对。');
        return;
      }
      const current = await manager.getSubscription();
      if (rev !== generation.current || expired()) return;
      if (current && !sameSender(current, code)) {
        setActive(true);
        setNote('手机保留了另一组配对，请先解除旧配对。');
        return;
      }
      const sub =
        current ?? (await manager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
      if (rev !== generation.current || expired()) return;
      setActive(true);
      const sealed = await sealSubscription(code, sub);
      if (rev !== generation.current || expired()) return;
      setInvite('');
      setReply(sealed);
      setNote('请在电脑确认配对。');
    } catch {
      if (rev === generation.current) setNote('暂时无法订阅 Apple 通知。');
    } finally {
      if (rev === generation.current) setWaiting(false);
    }
  }
  async function revoke(): Promise<void> {
    if (!manager || waiting) return;
    const rev = ++generation.current;
    clearDeadline();
    setWaiting(true);
    setReply('');
    setInvite('');
    try {
      const sub = await manager.getSubscription();
      if (rev !== generation.current) return;
      if (sub) await sub.unsubscribe();
      if (rev !== generation.current) return;
      if (await manager.getSubscription()) throw new Error('ACTIVE');
      if (rev === generation.current) {
        setActive(false);
        setNote('已取消本机订阅。');
      }
    } catch {
      if (rev === generation.current) setNote('取消结果未知，请在系统通知设置中检查。');
    } finally {
      if (rev === generation.current) setWaiting(false);
    }
  }
  return (
    <div className="mobile-alert">
      <p>{t('仅接收通用提示。不会在手机上显示标的、账户、金额或订单。')}</p>
      {!manager || !('Notification' in window) ? (
        <p>{t('请使用 iOS 16.4 或更新版本，从主屏幕打开此页面。')}</p>
      ) : (
        <>
          <label>
            {t('电脑配对码')}
            <input
              type="text"
              value={invite}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={220}
              onChange={(e) => {
                if (e.target.value.trim()) beginDeadline();
                else clearDeadline();
                setInvite(e.target.value);
                setReply('');
                setNote(null);
              }}
              placeholder="ta1.…"
              disabled={waiting}
            />
          </label>
          <button
            type="button"
            disabled={waiting || !invite.trim()}
            onClick={() => void subscribe()}
          >
            {t('允许通知并生成加密回执')}
          </button>
          {reply && (
            <>
              <label>
                {t('加密回执')}
                <textarea
                  readOnly
                  value={reply}
                  onFocus={(e) => e.currentTarget.select()}
                  spellCheck={false}
                  rows={2}
                />
              </label>
              <button
                type="button"
                onClick={async () => {
                  if (expired()) return;
                  const rev = generation.current;
                  try {
                    await navigator.clipboard.writeText(reply);
                    if (rev === generation.current) setNote('已复制回执');
                  } catch {
                    if (rev === generation.current) setNote('请长按回执手动复制。');
                  }
                }}
              >
                {t('复制回执到电脑')}
              </button>
            </>
          )}
          <p role="status">{waiting ? t('正在处理，请稍候…') : note ? t(note) : ''}</p>
          {active && (
            <button
              type="button"
              className="plain"
              disabled={waiting}
              onClick={() => void revoke()}
            >
              {t('解除手机配对')}
            </button>
          )}
        </>
      )}
    </div>
  );
}
