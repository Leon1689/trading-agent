import { DesktopReceipt } from './DesktopReceipt.tsx';
import { ShowPairCode, type PairInput } from '../../shared/PairingCode.tsx';
import { useCallback, useEffect, useState, useRef, type ReactNode } from 'react';
import { PhoneInstall } from './PhoneInstall.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import type { ApiClient } from '../../shared/api.ts';
import {
  ApplePairingSchema,
  type ApplePairing,
} from '../../../../../packages/contracts/src/phone-push.ts';

export function PhoneAlerts({
  client,
  change,
}: {
  client: ApiClient;
  change: (active: boolean) => void;
}): ReactNode {
  const t = useI18n();
  const [view, setView] = useState<ApplePairing | null>(null);
  const [accept, setAccept] = useState(false);
  const [publicQR, setPublicQR] = useState(false);
  const direct = !!view?.direct && !publicQR;
  const [open, setOpen] = useState(false);
  const [reply, setReply] = useState<PairInput | null>(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const active = useRef<AbortController | null>(null);
  const onReceipt = useCallback((value: PairInput | null) => {
    setAccept(false);
    setReply(value);
    setNotice(null);
  }, []);
  const expire = useCallback(() => {
    setView(null);
    change(false);
    setPublicQR(false);
    setReply(null);
    setAccept(false);
    setNotice(view?.state === 'WAITING' ? '配对已过期，请重新生成。' : null);
  }, [change, view?.state]);
  useEffect(() => {
    const ctl = new AbortController();
    active.current = ctl;
    void client
      .get('/api/human/iphone-alerts', ApplePairingSchema, ctl.signal)
      .then((v) => {
        if (!ctl.signal.aborted) {
          setView(v);
          change(v.state === 'PAIRED');
        }
      })
      .catch(() => {
        if (!ctl.signal.aborted) change(false);
      })
      .finally(() => {
        if (active.current === ctl) active.current = null;
      });
    return () => active.current?.abort();
  }, [client, change]);
  useEffect(() => {
    if (!view?.expiresAt) return;
    const until = Date.parse(view.expiresAt);
    const resume = (): void => {
      if (Date.now() >= until) expire();
    };
    const timer = window.setTimeout(expire, Math.max(0, until - Date.now()));
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('pageshow', resume);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('pageshow', resume);
    };
  }, [view, expire]);
  useEffect(() => {
    function clearReceipt(): void {
      setAccept(false);
      setReply(null);
      setRevision((v) => v + 1);
      setNotice(null);
    }
    window.addEventListener('pagehide', clearReceipt);
    return () => window.removeEventListener('pagehide', clearReceipt);
  }, []);
  async function action(name: 'invite' | 'enroll' | 'disconnect'): Promise<void> {
    if (active.current || busy) return;
    if (
      name === 'enroll' &&
      (!reply || !accept || !view?.expiresAt || Date.parse(view.expiresAt) <= Date.now())
    )
      return;
    const ctl = new AbortController();
    active.current = ctl;
    setNotice(null);
    setBusy(true);
    const input =
      name === 'enroll' && reply
        ? {
            ...(reply.packet ? { reply: reply.packet } : { code: reply.code }),
            consent: 'MY_PERSONAL_IPHONE',
          }
        : {};
    setRevision((v) => v + 1);
    setReply(null);
    setAccept(false);
    try {
      const v = await client.write(
        '/api/human/iphone-alerts/' + name,
        input,
        ApplePairingSchema,
        'POST',
        ctl.signal,
      );
      if (!ctl.signal.aborted) {
        setPublicQR(false);
        setView(v);
        change(v.state === 'PAIRED');
      }
    } catch {
      if (!ctl.signal.aborted) setNotice('回执不匹配、已过期或当前无法连接，请重新核对。');
    } finally {
      if (!ctl.signal.aborted) setBusy(false);
      if (active.current === ctl) active.current = null;
    }
  }
  return (
    <details
      className="mobile-access"
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
        setPublicQR(false);
        setReply(null);
        setAccept(false);
        setNotice(null);
      }}
    >
      <summary>{t('手机提醒')} · iPhone</summary>
      {open && (
        <>
          <p>{t('手机提醒独立授权，只发送通用文字。配对本身不会发送提醒，也不会打开远程访问。')}</p>
          {view?.state !== 'PAIRED' && !view?.invite && <PhoneInstall />}
          {view?.state === 'PAIRED' ? (
            <p role="status">{t('手机提醒已配对，请在未读通知下逐条核对。')}</p>
          ) : view?.invite ? (
            <div className="receipt-pairing">
              <div>
                <ShowPairCode
                  desk
                  direct={direct}
                  phoneOrigin={view.phoneOrigin}
                  onPublicChange={(enable) => {
                    onReceipt(null);
                    setPublicQR(enable);
                    setRevision((n) => n + 1);
                  }}
                  expires={view.expiresAt ? Date.parse(view.expiresAt) : undefined}
                  packet={view.invite}
                  copyAllowed={() => !!view.expiresAt && Date.parse(view.expiresAt) > Date.now()}
                />
                <p className="fine-print">
                  {direct
                    ? t('私人手机可输入短码。公开版请扫码或复制。')
                    : t('用 iPhone 相机打开配对页，或在手机铃铛内扫码。')}
                </p>
              </div>
              <div className="receipt-entry">
                <DesktopReceipt
                  key={revision}
                  client={client}
                  direct={direct}
                  invite={view.invite}
                  expires={Date.parse(view.expiresAt ?? '')}
                  disabled={busy}
                  change={onReceipt}
                  expire={expire}
                />
                <label className="check">
                  <input
                    type="checkbox"
                    disabled={!reply || busy}
                    checked={accept}
                    onChange={(e) => setAccept(e.target.checked)}
                  />
                  {t('我已核对这是我本人手机的回执')}
                </label>
                <button
                  type="button"
                  disabled={!accept || !reply || busy}
                  onClick={() => void action('enroll')}
                >
                  {t('绑定这部 iPhone')}
                </button>
              </div>
            </div>
          ) : (
            <button type="button" disabled={busy} onClick={() => void action('invite')}>
              {t('生成提醒配对码')}
            </button>
          )}
          {view?.expiresAt && (
            <>
              <p>
                {t('配对有效至')} {new Date(view.expiresAt).toLocaleString()}
              </p>
              <button type="button" disabled={busy} onClick={() => void action('disconnect')}>
                {t('解除提醒配对')}
              </button>
            </>
          )}
          {notice && <p role="status">{t(notice)}</p>}
        </>
      )}
    </details>
  );
}
