import { useEffect, useState, type ReactNode } from 'react';
import { EnterPairCode, type PairInput } from '../../shared/PairingCode.tsx';
import type { ApiClient } from '../../shared/api.ts';
import { useI18n } from '../../shared/i18n.tsx';
import {
  ReceiptStatusSchema,
  type ReceiptStatus,
} from '../../../../../packages/contracts/src/phone-push.ts';

export function DesktopReceipt({
  client,
  invite,
  direct,
  expires,
  disabled,
  suspended = false,
  change,
  expire,
}: {
  client: ApiClient;
  invite: string;
  direct: boolean;
  expires: number;
  disabled: boolean;
  suspended?: boolean;
  change: (receipt: PairInput | null, issue?: 'MISMATCH' | 'RETRY') => void;
  expire: () => void;
}): ReactNode {
  const t = useI18n();
  const [candidate, setCandidate] = useState<PairInput | null>(null);
  const [result, setResult] = useState<ReceiptStatus['status'] | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!candidate || disabled) return;
    const ctl = new AbortController();
    const input = candidate.packet
      ? { reply: candidate.packet }
      : { code: candidate.code, via: direct ? 'DIRECT' : 'RELAY' };
    const timer = window.setTimeout(
      () => {
        if (Date.now() >= expires) return expire();
        void client
          .write('/api/human/iphone-alerts/verify', input, ReceiptStatusSchema, 'POST', ctl.signal)
          .then(({ status }) => {
            if (ctl.signal.aborted) return;
            if (Date.now() >= expires || status === 'EXPIRED') return expire();
            setResult(status);
            if (status === 'MATCH') change(candidate);
            else change(null, status === 'MISMATCH' ? 'MISMATCH' : 'RETRY');
          })
          .catch(() => {
            if (!ctl.signal.aborted) {
              setResult('UNAVAILABLE');
              change(null, 'RETRY');
            }
          });
      },
      candidate.packet ? 0 : 240,
    );
    return () => {
      window.clearTimeout(timer);
      ctl.abort();
    };
  }, [candidate, client, direct, disabled, change, expire, expires, retry]);
  return (
    <>
      <EnterPairCode
        desk
        direct={direct}
        expectedInvite={invite}
        disabled={disabled || suspended}
        change={(value) => {
          setCandidate(value);
          change(null);
          setResult(null);
        }}
      />
      {candidate && (
        <div className="receipt-result">
          <p role="status">
            {!result
              ? t('正在核对回执…')
              : result === 'MATCH'
                ? candidate.packet
                  ? t('请核对两边显示的数字。')
                  : t('回执码已匹配，请确认是你的手机。')
                : result === 'MISMATCH'
                  ? t('未匹配。请检查 12 位回执码，或改用扫码。')
                  : t('暂时无法核对，请重试或扫码。')}
          </p>
          {result === 'MISMATCH' && !direct && !candidate.packet && (
            <p className="fine-print">
              {t('请用本次邀请生成的手机回执码。旧码和仅扫码模式不能手输。')}
            </p>
          )}
          {result && result !== 'MATCH' && (
            <button
              className="plain"
              type="button"
              disabled={disabled}
              onClick={() => {
                change(null);
                setResult(null);
                setRetry((n) => n + 1);
              }}
            >
              {t('重新核对回执')}
            </button>
          )}
        </div>
      )}
    </>
  );
}
