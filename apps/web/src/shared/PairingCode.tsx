import { useState, useRef, useEffect, type ReactNode } from 'react';
import {
  deskDigits,
  phoneDigits,
  invitationPattern,
  receiptPattern,
} from '../../../../packages/contracts/src/phone-code.ts';
import { useI18n } from './i18n.tsx';
import { PhoneQr, ScanCode } from './PhoneQr.tsx';
import { formatCode, shortCode } from './phone-code.ts';
import { invitationURL, readInvitation } from './phone-link.ts';
import './pairing-code.css';

export type PairInput = { code: string; packet?: string; expires?: number };
export function ShowPairCode({
  desk,
  packet,
  direct,
  code,
  copyAllowed,
  phoneOrigin,
  onPublicChange,
  guidance,
  receiptMode,
  expires,
}: {
  desk: boolean;
  packet?: string;
  direct?: boolean;
  code?: string;
  copyAllowed: () => boolean;
  phoneOrigin?: string;
  onPublicChange?: (value: boolean) => void;
  guidance?: string;
  receiptMode?: 'PENDING' | 'MANUAL' | 'SCAN';
  expires?: number;
}): ReactNode {
  const t = useI18n();
  const [view, setView] = useState<{ packet: string; code: string } | null>(null);
  const [qr, setQr] = useState(true);
  const [offline, setOffline] = useState(false);
  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let current = true;
    setCopied(null);
    setQr(true);
    setOffline(false);
    setError(false);
    if (packet)
      void shortCode(packet)
        .then((value) => {
          if (current) setView({ packet, code: value });
        })
        .catch(() => {
          if (current) setError(true);
        });
    return () => {
      current = false;
    };
  }, [packet, code]);
  const digits = packet && view?.packet === packet ? view.code : code;
  const symbol = !desk
    ? (packet ?? digits)
    : digits && packet && expires
      ? invitationURL({ code: digits, packet, expires }, offline ? undefined : phoneOrigin)
      : undefined;
  const manual = !desk && receiptMode === 'MANUAL';
  const label = desk ? t('电脑配对码') : manual ? t('手机回执码') : t('扫码核对码');
  async function copy(value: string): Promise<void> {
    if (!copyAllowed()) return;
    if (!desk && (!manual || value !== digits || !phoneDigits.test(value))) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied('ok');
    } catch {
      setCopied('failed');
    }
  }
  return (
    <section className="pair-code">
      {receiptMode !== 'PENDING' && <span>{label}</span>}
      {digits && receiptMode !== 'PENDING' && (
        <output dir="ltr" aria-label={label}>
          {formatCode(digits)}
        </output>
      )}
      {error && <p role="alert">{t('无法生成短码，请重试。')}</p>}
      {guidance && <p role="status">{guidance}</p>}
      <div className="pair-actions">
        {manual && digits && phoneDigits.test(digits) && (
          <button type="button" onClick={() => void copy(digits)}>
            {t('复制 12 位回执码')}
          </button>
        )}
        {desk && (!packet || direct) && digits && (
          <button type="button" onClick={() => void copy(digits)}>
            {t('复制短码')}
          </button>
        )}
        {(packet || (!desk && digits)) && (
          <>
            <button
              type="button"
              className={desk ? undefined : 'plain'}
              aria-expanded={qr}
              onClick={() => {
                if (copyAllowed()) setQr(!qr);
              }}
            >
              {qr ? t('收起二维码') : t('显示二维码')}
            </button>
            {desk && packet && expires && digits && (
              <button
                type="button"
                className="plain"
                onClick={() => void copy(invitationURL({ code: digits, packet, expires }))}
              >
                {t('复制配对数据')}
              </button>
            )}
          </>
        )}
      </div>
      {qr && symbol && (
        <PhoneQr value={symbol} label={desk ? t('电脑配对二维码') : t('手机回执二维码')} />
      )}
      {qr && phoneOrigin && (
        <button
          type="button"
          className="plain"
          onClick={() => {
            if (!copyAllowed()) return;
            setOffline(!offline);
            onPublicChange?.(!offline);
          }}
        >
          {offline ? t('改用私人版二维码') : t('改用公开版二维码')}
        </button>
      )}
      {copied && (
        <p role="status">{copied === 'ok' ? t('已复制') : t('复制失败，请改用扫码或核对短码。')}</p>
      )}
    </section>
  );
}

export function EnterPairCode({
  desk,
  direct,
  change,
  disabled,
  expectedInvite,
  initial,
}: {
  desk: boolean;
  direct: boolean;
  change: (next: PairInput | null) => void;
  disabled: boolean;
  expectedInvite?: string;
  initial?: string;
}): ReactNode {
  const t = useI18n();
  const [digits, setDigits] = useState(initial ?? '');
  const [status, setStatus] = useState<'expired' | 'invalid' | 'paste' | 'ready' | null>(
    initial ? 'ready' : null,
  );
  const version = useRef(0);
  const [scan, setScan] = useState(0);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  const label = desk ? t('手机回执码') : t('电脑配对码');
  const codePattern = desk ? phoneDigits : deskDigits;
  const packetPattern = desk ? receiptPattern : invitationPattern;
  function receive(raw: string, scanned = false): void {
    if (disabled) return;
    const n = ++version.current;
    setStatus(null);
    change(null);
    if (raw.length > 4400) {
      setDigits('');
      setStatus('invalid');
      return;
    }
    const value = raw.trim();
    if (!desk && value.startsWith('https://')) {
      setDigits('');
      void readInvitation(value, direct ? window.location.origin : undefined)
        .then((ticket) => {
          if (version.current !== n) return;
          if (typeof ticket === 'string') return setStatus(ticket);
          if (ticket.expires <= Date.now()) return setStatus('expired');
          setDigits(ticket.code);
          setStatus('ready');
          change(ticket);
        })
        .catch(() => {
          if (version.current === n) setStatus('invalid');
        });
      return;
    }
    const numeric = value.replace(/[ -]/g, '');
    if (value.length <= 15 && /^[0-9]{0,12}$/.test(numeric)) {
      setDigits(numeric);
      if (numeric.length === 12) {
        if (!codePattern.test(numeric) || (scanned && desk && !direct)) setStatus('invalid');
        else if (!desk && !direct) setStatus('paste');
        else change({ code: numeric });
      }
      return;
    }
    setDigits('');
    if (
      !packetPattern.test(value) ||
      (desk && value.split('.')[1] !== expectedInvite?.split('.')[1])
    ) {
      setStatus('invalid');
      return;
    }
    void shortCode(value)
      .then((code) => {
        if (version.current !== n) return;
        setDigits(code);
        setStatus('ready');
        change({ code, packet: value });
      })
      .catch(() => {
        if (version.current === n) setStatus('invalid');
      });
  }
  return (
    <div className="pair-input">
      <label>
        {label}
        <input
          aria-label={label}
          value={digits}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={14}
          disabled={disabled}
          onPaste={(e) => {
            e.preventDefault();
            setScan((v) => v + 1);
            receive(e.clipboardData.getData('text/plain'));
          }}
          onChange={(e) => {
            setScan((v) => v + 1);
            receive(e.currentTarget.value);
          }}
          placeholder={
            desk ? t('输入 12 位或扫码') : direct ? t('输入 12 位数字') : t('扫码或粘贴')
          }
        />
      </label>
      <ScanCode
        key={scan}
        disabled={disabled}
        read={(raw) => receive(raw, true)}
        startScan={() => receive('')}
      />
      {status === 'expired' && <p role="alert">{t('配对已过期，请重新生成。')}</p>}
      {status === 'invalid' && <p role="alert">{t('请检查代码和配对方向。')}</p>}
      {status === 'paste' && <p role="status">{t('请扫码或粘贴配对数据。')}</p>}
      {!desk && status === 'ready' && <p role="status">{t('请核对两边显示的数字。')}</p>}
    </div>
  );
}
