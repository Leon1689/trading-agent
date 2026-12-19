import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../shared/i18n.tsx';
import type { MessageKey } from '../shared/messages.ts';
import { parseInvite, sameSender, sealSubscription } from './pairing.ts';
import { ShowPairCode, EnterPairCode, type PairInput } from '../shared/PairingCode.tsx';
import { shortCode, formatCode } from '../shared/phone-code.ts';
import { invitationURL, type PairEntry, type PairTicket } from '../shared/phone-link.ts';

export interface AlertHandoff {
  claim(code: string, signal: AbortSignal): Promise<{ invite: string; expiresAt: string }>;
  deposit(reply: string, signal: AbortSignal): Promise<{ code: string; expiresAt: string }>;
}
export type ReceiptRelay = (
  invite: string,
  digits: string,
  packet: string,
  expires: number,
  signal: AbortSignal,
) => Promise<void>;
type PhoneReply = PairInput &
  ({ mode: 'MANUAL' | 'SCAN' | 'PENDING' } | { mode: 'RETRY'; invite: string });
type Props = {
  relay?: ReceiptRelay;
  standalone: boolean;
  registration: ServiceWorkerRegistration | null;
  exchange?: AlertHandoff;
  entry: PairEntry | null;
};
function BrowserHandoff({ ticket }: { ticket: PairTicket }): ReactNode {
  const t = useI18n();
  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null);
  async function copy(): Promise<void> {
    if (Date.now() >= ticket.expires) return;
    try {
      await navigator.clipboard.writeText(ticket.packet ? invitationURL(ticket) : ticket.code);
      setCopied('ok');
    } catch {
      setCopied('failed');
    }
  }
  return (
    <>
      <div className="pair-code">
        <span>{t('电脑配对码')}</span>
        <output dir="ltr" aria-label={t('电脑配对码')}>
          {formatCode(ticket.code)}
        </output>
        <div className="pair-actions">
          <button type="button" onClick={() => void copy()}>
            {copied === 'ok' ? t('已复制') : ticket.packet ? t('复制配对邀请') : t('复制短码')}
          </button>
        </div>
      </div>
      <p role="status">
        {copied === 'failed'
          ? t('复制失败，请改用扫码或核对短码。')
          : ticket.packet
            ? t('主屏幕打开 trading agent，点铃铛 → 配对设置，粘贴到「电脑配对码」。')
            : t('回到主屏幕的 trading agent，点铃铛 → 配对设置，输入上面的数字。')}
      </p>
      {ticket.packet && <p>{t('也可在「配对设置」里扫码。')}</p>}
    </>
  );
}
export function MobilePush({ standalone, registration, exchange, entry, relay }: Props): ReactNode {
  const t = useI18n();
  const first = entry && typeof entry !== 'string' ? entry : null;
  const [input, setInput] = useState<PairInput | null>(first);
  const [claimed, setClaimed] = useState('');
  const [reply, setReply] = useState<PhoneReply | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [note, setNote] = useState<MessageKey | null>(
    entry === 'expired'
      ? '配对已过期，请重新生成。'
      : entry === 'invalid'
        ? '请检查代码和配对方向。'
        : null,
  );
  const [qrOnly, setQrOnly] = useState(false);
  // A legacy QR may contain only the validated public packet. Its local
  // deadline is set on input. The original desktop lease is still authoritative.
  const offerManual = !exchange && !!relay && !!input?.packet;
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
    return () => {
      generation.current++;
      operation.current?.abort();
    };
  }, [manager]);
  useEffect(() => {
    if (first) limit(first.expires);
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
  }, [first]);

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

  async function publish(
    invite: string,
    digits: string,
    packet: string,
    request: ReturnType<typeof begin>,
  ): Promise<void> {
    if (!relay || exchange || qrOnly || !request.live() || !deadline.current) return;
    setReply({ packet, code: digits, mode: 'PENDING' });
    try {
      await relay(invite, digits, packet, deadline.current, request.signal);
      if (!request.live()) return;
      setReply({ packet, code: digits, mode: 'MANUAL' });
      setNote('在电脑输入 12 位，或用电脑扫码。');
    } catch {
      if (!request.live()) return;
      setReply({ packet, code: digits, mode: 'RETRY', invite });
      setNote('手输暂不可用，请用电脑扫码。');
    }
  }
  async function retryManual(): Promise<void> {
    if (!manager || !relay || exchange || qrOnly || waiting || reply?.mode !== 'RETRY' || expired())
      return;
    const request = begin();
    try {
      const sub = await manager.getSubscription();
      if (!request.live()) return;
      if (!sub || !sameSender(sub, reply.invite)) {
        reset('回执传输未确认，请在电脑重新配对。');
        return;
      }
      // The previous envelope may have arrived before its acknowledgement was
      // lost. Re-seal for a new one-time slot. Never extend the invitation.
      const sealed = await sealSubscription(reply.invite, sub);
      if (!request.live()) return;
      const digits = await shortCode(sealed);
      if (request.live()) await publish(reply.invite, digits, sealed, request);
    } catch {
      if (request.live()) setNote('手输暂不可用，请用电脑扫码。');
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
        setReply({ code: digits, mode: 'MANUAL' });
        setNote('在电脑输入 12 位，或用电脑扫码。');
      } else if (offerManual && !qrOnly) {
        await publish(code, digits, sealed, request);
        if (!request.live()) return;
      } else {
        setReply({ packet: sealed, code: digits, mode: 'SCAN' });
        setNote(qrOnly ? '仅扫码模式，请用电脑扫码。' : '请用电脑扫码，此页面未开启手输。');
      }
      setClaimed('');
      setInput(null);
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
      {!reply && (!first || manager) && (
        <p>{t('仅接收通用提示。不会在手机上显示标的、账户、金额或订单。')}</p>
      )}
      {!manager || !('Notification' in window) ? (
        first && input && !standalone ? (
          <BrowserHandoff ticket={first} />
        ) : (
          <p role="status">
            {note ? t(note) : t('请使用 iOS 16.4 或更新版本，从主屏幕打开此页面。')}
          </p>
        )
      ) : (
        <>
          {reply ? (
            <>
              <ShowPairCode
                desk={false}
                code={reply.code}
                receiptMode={waiting ? 'PENDING' : reply.mode === 'RETRY' ? 'SCAN' : reply.mode}
                guidance={waiting ? t('正在准备手输，也可直接扫码。') : note ? t(note) : undefined}
                packet={reply.packet}
                copyAllowed={() => !!deadline.current && !expired()}
              />
              {reply.mode === 'RETRY' && !waiting && (
                <button type="button" onClick={() => void retryManual()}>
                  {t('重试手输')}
                </button>
              )}
            </>
          ) : (
            <>
              {claimed && input ? (
                <p>
                  {t('电脑配对码')} · {formatCode(input.code)}
                </p>
              ) : (
                <EnterPairCode
                  key={revision}
                  initial={revision === 0 ? first?.code : undefined}
                  desk={false}
                  direct={!!exchange}
                  disabled={waiting}
                  change={(value) => {
                    clearDeadline();
                    if (value && !limit(value.expires ?? Date.now() + 300000)) return;
                    setInput(value);
                    setNote(null);
                  }}
                />
              )}
              {offerManual && (
                <div className="pair-options">
                  <p>{t('仅在配对时中转加密回执，最多 5 分钟。')}</p>
                  <label className="pair-offline">
                    <input
                      type="checkbox"
                      disabled={waiting}
                      checked={qrOnly}
                      onChange={(event) => setQrOnly(event.target.checked)}
                    />
                    {t('仅用扫码，不经加密中转')}
                  </label>
                </div>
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
          {!reply && <p role="status">{waiting ? t('正在处理，请稍候…') : note ? t(note) : ''}</p>}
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
