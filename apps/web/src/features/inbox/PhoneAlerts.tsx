import { DesktopReceipt } from './DesktopReceipt.tsx';
import { ShowPairCode, type PairInput } from '../../shared/PairingCode.tsx';
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import './remote-notification.css';
import './desktop-pairing.css';
import { PhoneInstall, LatestPhone } from './PhoneInstall.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import type { ApiClient } from '../../shared/api.ts';
import { usePhonePairing, stateLabel, type PairingState } from './usePhonePairing.ts';

export interface PhonePanel {
  showCode(): void;
  openFor(notice: string): void;
}

export function PhoneAlerts({
  client,
  change,
  onInbox,
  ref,
}: {
  client: ApiClient;
  onInbox?: () => void;
  change?: (state: PairingState) => void;
  ref?: Ref<PhonePanel>;
}): ReactNode {
  const t = useI18n();
  const { state, view, notice, busy, check, run, expire } = usePhonePairing(client);
  const panel = useRef<HTMLDetailsElement>(null);
  const target = useRef<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [accept, setAccept] = useState(false);
  const [publicQR, setPublicQR] = useState(false);
  const direct = !!view?.direct && !publicQR;
  const [requested, setRequested] = useState(!!onInbox);
  const [install, setInstall] = useState(false);
  const [open, setOpen] = useState(false);
  const [reply, setReply] = useState<PairInput | null>(null);
  const [revision, setRevision] = useState(0);
  const [problem, setProblem] = useState<'MISMATCH' | 'RETRY' | null>(null);
  const stage = state === 'WAITING' ? (reply ? 'MATCHED' : (problem ?? state)) : state;
  const onReceipt = useCallback((value: PairInput | null, issue?: 'MISMATCH' | 'RETRY') => {
    setProblem(issue ?? null);
    setAccept(false);
    setReply(value);
  }, []);
  const clear = useCallback(() => {
    onReceipt(null);
    setRevision((v) => v + 1);
    setInstall(false);
    setPublicQR(false);
    setMissing(false);
  }, [onReceipt]);
  useEffect(() => change?.(stage), [change, stage]);
  // Consume a single user request after reading state. Never renew on timeout, a
  // failed read or a lost response. Existing invitations retain their deadline.
  useEffect(() => {
    if (!requested || busy) return;
    setRequested(false);
    if (state === 'OFF' || state === 'EXPIRED') void run({ name: 'invite' });
  }, [requested, busy, state, run]);
  useEffect(() => {
    window.addEventListener('pagehide', clear);
    return () => window.removeEventListener('pagehide', clear);
  }, [clear]);
  useEffect(() => {
    if (state !== 'WAITING') {
      onReceipt(null);
      setInstall(false);
      setPublicQR(false);
    }
  }, [state, onReceipt]);
  useImperativeHandle(
    ref,
    () => ({
      showCode(): void {
        const section = panel.current;
        if (!section) return;
        section.open = true;
        setOpen(true);
        setInstall(false);
        section.querySelector('summary')?.focus({ preventScroll: true });
        section.scrollIntoView({ block: 'start' });
        if (state === 'OFF' || state === 'EXPIRED' || (busy && !view)) setRequested(true);
        else if (state === 'UNAVAILABLE' || state === 'PAIRED') check();
      },
      openFor(id: string): void {
        const section = panel.current;
        if (!section) return;
        target.current = id;
        setMissing(false);
        section.open = true;
        section.querySelector('summary')?.focus({ preventScroll: true });
        section.scrollIntoView({ block: 'start' });
        // Never interrupt a receipt being typed, scanned, or reviewed.
        if (state === 'UNAVAILABLE' || state === 'OFF' || state === 'PAIRED') check();
      },
    }),
    [state, check, busy, view],
  );
  function backToReview(): void {
    const list = document.querySelector('[data-feature-target="notices"]');
    const origin = target.current
      ? document.getElementById('notification-' + target.current)
      : list;
    const button = origin?.querySelector<HTMLButtonElement>('[data-iphone-review]');
    if (!button || !list?.contains(button) || button.disabled) {
      setMissing(true);
      return;
    }
    setMissing(false);
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: 'center' });
  }
  function action(name: 'invite' | 'enroll' | 'disconnect' | 'check'): void {
    if (busy) return;
    if (name === 'enroll') {
      if (!reply || !accept || state !== 'WAITING') return;
      if (!view?.expiresAt || Date.parse(view.expiresAt) <= Date.now()) return expire();
      void run({ name, reply });
    } else void run({ name });
    clear();
  }
  const content = (
    <>
      <p className="fine-print">
        {t('手机提醒独立授权，只发送通用文字。配对本身不会发送提醒，也不会打开远程访问。')}
      </p>
      {busy && <p role="status">{t(stateLabel[stage])}</p>}
      {notice && <p role="status">{t(notice)}</p>}
      {state === 'OFF' || state === 'EXPIRED' ? (
        <div className="alert-link-actions">
          <button type="button" onClick={() => action('invite')}>
            {t('生成提醒配对码')}
          </button>
          <PhoneInstall />
        </div>
      ) : state === 'PAIRED' ? (
        <>
          <p role="status">{t('手机提醒已配对，请在未读通知下逐条核对。')}</p>
          <button type="button" onClick={onInbox ?? backToReview}>
            {onInbox ? t('收件箱') : t('前往核对提醒')}
          </button>
          <PhoneInstall />
          {missing && <p role="status">{t('没有找到可核对的未读通知，请检查筛选和隐藏设置。')}</p>}
        </>
      ) : state === 'WAITING' && view?.invite ? (
        <div className="receipt-pairing">
          <div>
            <div hidden={install}>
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
            </div>
            {install && <LatestPhone />}
          </div>
          <div className="phone-steps">
            {!install && (
              <p className="fine-print">
                {direct
                  ? t('私人手机可输入短码。公开版请扫码或复制。')
                  : t('用 iPhone 相机打开，或点手机铃铛 → 配对设置 → 扫码。')}
              </p>
            )}
            <div className="receipt-entry" hidden={install}>
              <DesktopReceipt
                key={revision}
                client={client}
                direct={direct}
                invite={view.invite}
                expires={Date.parse(view.expiresAt ?? '')}
                disabled={busy}
                suspended={install}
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
            <button
              type="button"
              className="plain"
              onClick={() => {
                setAccept(false);
                setInstall((value) => !value);
              }}
            >
              {install ? t('返回配对') : t('打开新版手机页')}
            </button>
          </div>
        </div>
      ) : null}
      <div className="alert-link-actions">
        {view?.expiresAt && !busy && (
          <span className="fine-print">
            {t('配对有效至')} {new Date(view.expiresAt).toLocaleString()}
          </span>
        )}
        <button type="button" className="plain" disabled={busy} onClick={() => action('check')}>
          {t('重新检查配对')}
        </button>
        {view?.expiresAt && !busy && (
          <button type="button" className="plain" onClick={() => action('disconnect')}>
            {t('解除提醒配对')}
          </button>
        )}
      </div>
    </>
  );
  if (onInbox) return <div className="iphone-alerts">{content}</div>;
  return (
    <details
      className="mobile-access iphone-alerts"
      ref={panel}
      id="iphone-alerts"
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
        if (!e.currentTarget.open) {
          setRequested(false);
          clear();
        }
      }}
    >
      <summary>
        <span>{t('手机提醒')} · iPhone</span>
        <span className="pairing-badge" data-state={stage}>
          {t(stateLabel[stage])}
        </span>
      </summary>
      {open && content}
    </details>
  );
}
