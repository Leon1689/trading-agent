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
  change,
  expire,
}: {
  client: ApiClient;
  invite: string;
  direct: boolean;
  expires: number;
  disabled: boolean;
  change: (receipt: PairInput | null) => void;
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
          })
          .catch(() => {
            if (!ctl.signal.aborted) setResult('UNAVAILABLE');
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
        disabled={disabled}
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
          {result && result !== 'MATCH' && (
            <button
              className="plain"
              type="button"
              disabled={disabled}
              onClick={() => {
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
