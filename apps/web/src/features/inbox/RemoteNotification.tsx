import { stateLabel, type PairingState } from './usePhonePairing.ts';
import { appleAlert } from '../../../../../packages/contracts/src/phone-push.ts';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  PushChannelSchema,
  PushReviewSchema,
  PushResultSchema,
  pushMessage,
} from '../../../../../packages/contracts/src/notification-push.ts';
import type {
  PushChannel,
  PushNotice,
  PushReview,
  PushOutcome,
} from '../../../../../packages/contracts/src/notification-push.ts';
import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import './remote-notification.css';

export type PushAvailability = PushChannel['state'] | 'CHECKING' | 'UNAVAILABLE';
export function usePushChannel(client: ApiClient): PushAvailability {
  const [state, setState] = useState<PushAvailability>('CHECKING');
  useEffect(() => {
    const token = new AbortController();
    setState('CHECKING');
    void client
      .get('/api/inbox/push', PushChannelSchema, token.signal)
      .then((channel) => {
        if (!token.signal.aborted) setState(channel.state);
      })
      .catch(() => {
        if (!token.signal.aborted) setState('UNAVAILABLE');
      });
    return () => token.abort();
  }, [client]);
  return state;
}
const channelCopy: Record<PushAvailability, MessageKey> = {
  CHECKING: '正在核对本机远端推送配置…',
  UNAVAILABLE: '无法读取远端推送配置。请稍后刷新，未自动发送。',
  OFF: 'Pushover 未配置，可另行配对 iPhone 提醒。',
  MISSING_CREDENTIALS: 'Pushover 凭据缺失或格式不符，无法发送。请核对本机独立配置。',
  CONFIGURED: 'Pushover 已配置，将在发送前核对接收端。可在未读通知下逐条确认发送通用提示。',
};
export function RemoteChannelStatus({ state }: { state: PushAvailability }): ReactNode {
  const t = useI18n();
  return (
    <div className="push-channel">
      <p role="status">{t(channelCopy[state])}</p>
      <p className="fine-print">
        {t('不会自动发送。关闭页面、离线或检查失败都不会触发其他投递通道。')}
      </p>
    </div>
  );
}
const resultCopy: Record<PushOutcome, MessageKey> = {
  QUEUED: '服务已受理，设备是否收到仍未知。',
  REJECTED: '服务拒收，请核对接收端和配额。未重发。',
  RECIPIENT_UNVERIFIED: '未核实接收端或有效设备，没有发送提示。',
  CANCELLED: '投递前已取消，可能是会话、通知或确认时限变化。没有发送提示。',
  UNKNOWN: '发送结果未知，请核对接收设备。已锁定此通知，不会重发。',
};
export function RemotePushStatus({
  review,
}: {
  review: Exclude<PushReview, { status: 'READY' }>;
}): ReactNode {
  const t = useI18n();
  if (review.status === 'RECORDED')
    return (
      <div className="push-receipt" role="status">
        <p>{t(resultCopy[review.result.status])}</p>
        <p className="fine-print">
          {t('本机登记时间 {at} · 每条通知只保留一次投递尝试。', { at: review.result.startedAt })}
        </p>
      </div>
    );
  if (review.status === 'PENDING')
    return <p role="status">{t('正在处理。请稍后核对记录，无需重发。')}</p>;
  if (review.status === 'INELIGIBLE')
    return <p role="status">{t('没有投递记录。只能对当前未读且未归档的通知发起投递。')}</p>;
  return <p role="status">{t(channelCopy[review.status])}</p>;
}

export function RemoteNotification({
  client,
  notice,
  ready,
  iphone,
}: {
  iphone?: { stage: PairingState; open: () => void };
  client: ApiClient;
  notice: PushNotice;
  ready: boolean;
}): ReactNode {
  const t = useI18n();
  const apple = !!iphone;
  const active = useRef<AbortController | null>(null);
  const [review, setReview] = useState<PushReview | null>(null);
  const [busy, setBusy] = useState<'CHECK' | 'SEND' | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [uncertain, setUncertain] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [expired, setExpired] = useState(false);
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );
  useEffect(() => {
    if (review?.status !== 'READY') return;
    const remaining = Date.parse(review.permit.expiresAt) - Date.now();
    const timer = setTimeout(
      () => {
        setExpired(true);
        setConfirmed(false);
      },
      Math.max(0, Math.min(60_000, remaining)),
    );
    return () => clearTimeout(timer);
  }, [review]);
  function reset(): void {
    setReview(null);
    setError(null);
    setConfirmed(false);
    setExpired(false);
    setUncertain(false);
  }
  async function inspect(send: boolean): Promise<void> {
    if (active.current) return;
    const permit = review?.status === 'READY' ? review.permit : null;
    if (
      send &&
      (!ready || !permit || !confirmed || expired || Date.parse(permit.expiresAt) <= Date.now())
    ) {
      setExpired(true);
      setConfirmed(false);
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    reset();
    setBusy(send ? 'SEND' : 'CHECK');
    try {
      let value: PushReview;
      if (send && permit) {
        const result = await client.write(
          apple ? '/api/human/iphone-alerts/send' : '/api/human/notification-push/send',
          {
            ...permit,
            consent: apple
              ? 'SEND_ONE_GENERIC_NOTICE_TO_MY_IPHONE'
              : 'SEND_ONE_GENERIC_NOTICE_TO_PERSONAL_PUSHOVER',
          },
          PushResultSchema,
          'POST',
          controller.signal,
        );
        if (result.id !== notice.id || result.noticeRevision !== notice.revision)
          throw Error('Push identity changed');
        value = { status: 'RECORDED', result };
      } else {
        value = await client.write(
          apple ? '/api/human/iphone-alerts/preview' : '/api/human/notification-push/preview',
          notice,
          PushReviewSchema,
          'POST',
          controller.signal,
        );
        const id =
          value.status === 'READY'
            ? value.permit.id
            : value.status === 'RECORDED'
              ? value.result.id
              : value.id;
        if (
          id !== notice.id ||
          (value.status === 'READY' && (value.permit.revision !== notice.revision || !ready)) ||
          (value.status === 'RECORDED' && value.result.noticeRevision > notice.revision)
        )
          throw Error('Push identity changed');
      }
      if (!controller.signal.aborted) setReview(value);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure);
        setUncertain(send);
      }
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(null);
      }
    }
  }
  return (
    <div className="remote-notice">
      {!busy &&
        review?.status !== 'READY' &&
        (iphone && !review && !uncertain ? (
          <div className="alert-link-actions">
            <button
              type="button"
              data-iphone-review=""
              aria-controls={ready ? undefined : 'iphone-alerts'}
              disabled={iphone.stage === 'CHECKING'}
              onClick={() => (ready ? void inspect(false) : iphone.open())}
            >
              {t('核对 iPhone 提醒')}
            </button>
            <span className="pairing-badge" data-state={iphone.stage}>
              {t(stateLabel[iphone.stage])}
            </span>
            {error != null && (
              <button type="button" className="plain" onClick={iphone.open}>
                {t('重新检查配对')}
              </button>
            )}
          </div>
        ) : (
          <button type="button" onClick={() => void inspect(false)}>
            {ready && !review && !uncertain ? t('核对远端投递') : t('查看投递记录')}
          </button>
        ))}
      {busy && (
        <p role="status">
          {busy === 'CHECK' ? t('正在核对本地记录…') : t('正在核对接收端和投递结果…')}
        </p>
      )}
      {review && review.status !== 'READY' && <RemotePushStatus review={review} />}
      {review?.status === 'READY' && (
        <div className="push-review">
          <h4>
            {apple ? t('向已配对的 iPhone 发送一条通用提示') : t('向 Pushover 发送一条通用提示')}
          </h4>
          <blockquote lang={apple ? 'zh-CN' : 'en'}>{apple ? appleAlert : pushMessage}</blockquote>
          <p>
            {apple
              ? t('将通过 Apple Web Push 向本次配对的手机投递。受理后仍需你核对是否收到。')
              : t(
                  '将先联系 Pushover 核对接收端，再向所配置用户的所有活跃设备投递。仅限本人的用户密钥，请勿配置群组。',
                )}
          </p>
          <p>
            {t(
              '不发送通知原文、账户、金额、标的或通知编号。服务可看到发送时间。每条仅尝试一次，没有自动重试。',
            )}
          </p>
          {expired ? (
            <p role="alert">{t('核对已过期，请关闭后重新核对。')}</p>
          ) : (
            <>
              <p className="fine-print">
                {t('本次核对有效至 {at}', { at: review.permit.expiresAt })}
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.currentTarget.checked)}
                />
                {t('我已核对本人接收端，同意发送上方通用提示。')}
              </label>
            </>
          )}
          <div className="actions">
            <button
              type="button"
              disabled={!confirmed || expired || !ready}
              onClick={() => void inspect(true)}
            >
              {t('仅发送这一次')}
            </button>
            <button type="button" onClick={reset}>
              {t('关闭核对')}
            </button>
          </div>
        </div>
      )}
      {uncertain && (
        <p role="alert">{t('本机未收到完整投递回执。请先查看投递记录，不要重复发送。')}</p>
      )}
      <ErrorNotice error={error} />
    </div>
  );
}
