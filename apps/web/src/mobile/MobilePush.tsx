import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../shared/i18n.tsx';
import type { MessageKey } from '../shared/messages.ts';
import { parseInvite, sameSender, sealSubscription } from './pairing.ts';
import { ShowPairCode, EnterPairCode, type PairInput } from '../shared/PairingCode.tsx';
import { shortCode, formatCode } from '../shared/phone-code.ts';

export interface AlertHandoff {
  claim(code: string, signal: AbortSignal): Promise<{ invite: string; expiresAt: string }>;
  deposit(reply: string, signal: AbortSignal): Promise<{ code: string; expiresAt: string }>;
}
type Props = {
  standalone: boolean;
  registration: ServiceWorkerRegistration | null;
  exchange?: AlertHandoff;
};
export function MobilePush({ standalone, registration, exchange }: Props): ReactNode {
  const t = useI18n();
  const [input, setInput] = useState<PairInput | null>(null);
  const [claimed, setClaimed] = useState('');
  const [reply, setReply] = useState<PairInput | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [note, setNote] = useState<MessageKey | null>(null);
  const [active, setActive] = useState(false);
  const [revision, setRevision] = useState(0);
  const generation = useRef(0);
  const operation = useRef<AbortController | null>(null);
  const deadline = useRef(0);
  const timeout = useRef<number | undefined>(undefined);
  const manager = standalone && registration?.pushManager;

  function clearDeadline(): void {
    deadline.current = 0;
    window.clearTimeout(timeout.current);
  }
  function reset(message: MessageKey | null): void {
    clearDeadline();
    generation.current++;
    operation.current?.abort();
    operation.current = null;
    setInput(null);
    setClaimed('');
    setReply(null);
    setWaiting(false);
    setRevision((v) => v + 1);
    setNote(message);
  }
  function expired(): boolean {
    if (!deadline.current || Date.now() < deadline.current) return false;
    reset('配对已过期，请重新生成。');
    return true;
  }
  function limit(until: number): boolean {
    window.clearTimeout(timeout.current);
    // A public page has no desktop clock. The desktop still checks the original lease.
    deadline.current = Math.min(deadline.current || Date.now() + 300000, until);
    if (expired()) return false;
    timeout.current = window.setTimeout(expired, Math.max(0, deadline.current - Date.now()));
    return true;
  }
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
    const hide = (): void => reset(null);
    const sync = (): void => {
      expired();
    };
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pagehide', hide);
    return () => {
      generation.current++;
      clearDeadline();
      operation.current?.abort();
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pagehide', hide);
    };
  }, [manager]);

  function begin(): { signal: AbortSignal; live: () => boolean; done: () => void } {
    const current = ++generation.current;
    operation.current?.abort();
    const request = new AbortController();
    operation.current = request;
    setWaiting(true);
    setNote(null);
    return {
      signal: request.signal,
      live: () => current === generation.current && !request.signal.aborted && !expired(),
      done: () => {
        if (current === generation.current) {
          operation.current = null;
          setWaiting(false);
        }
      },
    };
  }

  async function claim(): Promise<void> {
    if (!exchange || !input || input.packet || waiting || expired()) return;
    const request = begin();
    try {
      const found = await exchange.claim(input.code, request.signal);
      const actual = await shortCode(found.invite);
      if (actual !== input.code) throw Error('MISMATCH');
      if (request.live() && limit(Date.parse(found.expiresAt))) setClaimed(found.invite);
    } catch {
      if (request.live()) setNote('电脑码不匹配或已过期，请重新核对。');
    } finally {
      request.done();
    }
  }

  async function subscribe(): Promise<void> {
    if (!manager || waiting || expired()) return;
    const code = claimed || input?.packet;
    if (!code) return;
    let key;
    try {
      key = parseInvite(code).vapid;
    } catch {
      setNote('配对码无效，请从本机收件箱重新复制。');
      return;
    }
    const request = begin();
    let depositing = false;
    try {
      // Keep this call in the click handler, after the private code lookup has completed.
      const permission = await Notification.requestPermission();
      if (!request.live()) return;
      if (permission !== 'granted') {
        setNote('系统未允许通知，请在手机设置中核对。');
        return;
      }
      const current = await manager.getSubscription();
      if (!request.live()) return;
      if (current && !sameSender(current, code)) {
        setActive(true);
        setNote('手机保留了另一组配对，请先解除旧配对。');
        return;
      }
      const sub =
        current ?? (await manager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
      if (!request.live()) return;
      setActive(true);
      const sealed = await sealSubscription(code, sub);
      if (!request.live()) return;
      const digits = await shortCode(sealed);
      if (!request.live()) return;
      if (claimed && exchange) {
        depositing = true;
        const stored = await exchange.deposit(sealed, request.signal);
        if (!request.live() || !limit(Date.parse(stored.expiresAt))) return;
        if (stored.code !== digits) throw Error('MISMATCH');
        setReply({ code: digits });
      } else {
        setReply({ packet: sealed, code: digits });
      }
      setClaimed('');
      setInput(null);
      setNote(claimed ? '请在电脑输入手机回执码。' : '请用电脑扫码或粘贴回执数据。');
    } catch {
      if (request.live()) {
        if (depositing) reset('回执传输未确认，请在电脑重新配对。');
        else setNote('暂时无法订阅 Apple 通知。');
      }
    } finally {
      request.done();
    }
  }

  async function revoke(): Promise<void> {
    if (!manager || waiting) return;
    // Removing a previous subscription must not consume the new five-minute claim.
    if (!input || reply) reset(null);
    const req = begin();
    try {
      const sub = await manager.getSubscription();
      if (!req.live()) return;
      if (sub) await sub.unsubscribe();
      if (!req.live()) return;
      if (await manager.getSubscription()) throw Error('ACTIVE');
      if (req.live()) {
        setActive(false);
        setNote('已取消本机订阅。');
      }
    } catch {
      if (req.live()) setNote('取消结果未知，请在系统通知设置中检查。');
    } finally {
      req.done();
    }
  }
  return (
    <div className="mobile-alert">
      <p>{t('仅接收通用提示。不会在手机上显示标的、账户、金额或订单。')}</p>
      {!manager || !('Notification' in window) ? (
        <p>{t('请使用 iOS 16.4 或更新版本，从主屏幕打开此页面。')}</p>
      ) : (
        <>
          {reply ? (
            <ShowPairCode
              desk={false}
              code={reply.code}
              packet={reply.packet}
              copyAllowed={() => !!deadline.current && !expired()}
            />
          ) : (
            <>
              {claimed && input ? (
                <p>
                  {t('电脑配对码')} · {formatCode(input.code)}
                </p>
              ) : (
                <EnterPairCode
                  key={revision}
                  desk={false}
                  direct={!!exchange}
                  disabled={waiting}
                  change={(value) => {
                    clearDeadline();
                    if (value) limit(Date.now() + 300000);
                    setInput(value);
                    setNote(null);
                  }}
                />
              )}
              {exchange && !claimed && !input?.packet ? (
                <button type="button" disabled={waiting || !input} onClick={() => void claim()}>
                  {t('核对电脑码')}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={waiting || !(claimed || input?.packet)}
                  onClick={() => void subscribe()}
                >
                  {t('允许通知并生成回执')}
                </button>
              )}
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
