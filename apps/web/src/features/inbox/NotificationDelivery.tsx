import { RemoteChannelStatus } from './RemoteNotification.tsx';
import type { PushAvailability } from './RemoteNotification.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import type { ReactNode } from 'react';
import type { DeliveryControl } from './useDesktopDelivery.ts';
import type { DeliveryError } from './desktop-delivery.ts';
import { desktopReadTimeoutMs } from './desktop-delivery.ts';
const errors: Record<DeliveryError, MessageKey> = {
  UNSUPPORTED: '此浏览器不支持桌面通知。',
  PERMISSION_DENIED: '浏览器未授予通知权限，或权限已撤销。请在浏览器设置中核对。',
  READ_FAILED: '读取失败，桌面提醒已停止。请核对连接后重新启用。',
  READ_TIMEOUT: '读取通知超时，桌面提醒已停止。请先刷新收件箱并核对连接，再手动重新启用。',
  DELIVERY_FAILED: '桌面投递失败，提醒已停止。请从收件箱核对新事项。',
  HISTORY_LIMIT: '本次页面去重记录已达上限，提醒已停止。请先核对收件箱，再重新启用。',
  FEED_GAP: '新通知超出本次读取窗口，提醒已停止。请先核对完整收件箱。',
};
export function NotificationDelivery({
  control,
  push = 'OFF',
}: {
  control: DeliveryControl;
  push?: PushAvailability;
}): ReactNode {
  const t = useI18n();
  const { state } = control;
  return (
    <details className="notification-settings">
      <summary>{t('通知投递与隐私')}</summary>
      <RemoteChannelStatus state={push} />
      <p>
        {t(
          '本地收件箱可用。桌面提醒仅在本页启用后每 30 秒核对最近 200 条。后台节流、断网或超出窗口可能漏报，请以收件箱记录为准。',
        )}
      </p>
      <p>
        {t(
          '每次读取最多等待{seconds}秒；超时不会自动重试或补发历史通知。浏览器后台节流可能延迟超时提示。',
          {
            seconds: desktopReadTimeoutMs / 1000,
          },
        )}
      </p>
      <p role="status">
        {t('桌面状态：')}
        {state.status === 'ACTIVE'
          ? t('已启用')
          : state.status === 'STARTING'
            ? t('正在启用')
            : state.status === 'FAILED'
              ? t('已停止 · 出现错误')
              : t('未启用')}{' '}
        {t('· 浏览器权限：')}
        {state.permission === 'unsupported'
          ? t('不支持')
          : state.permission === 'granted'
            ? t('已授予')
            : state.permission === 'denied'
              ? t('已拒绝')
              : t('尚未选择')}{' '}
        {t('· 本次尝试展示：')}
        {state.delivered}
      </p>
      <p className="fine-print">
        {t(
          '浏览器报告展示 {shown} 次，点击 {opened} 次。系统可能未显示横幅，也无法据此确认已读。',
          { shown: state.shown ?? 0, opened: state.opened ?? 0 },
        )}
      </p>
      {state.error && <p role="alert">{t(errors[state.error])}</p>}
      <p>
        {t(
          '桌面通知只显示通用提示，不含账户、金额、标的或通知正文。启用时已有通知不会补发；刷新、退出或停止会结束本次提醒，重新启用不会追发历史。',
        )}
      </p>
      <div className="actions">
        <button
          type="button"
          disabled={
            state.status === 'STARTING' ||
            state.status === 'ACTIVE' ||
            state.permission === 'unsupported'
          }
          onClick={() => {
            void control.enable();
          }}
        >
          {t('启用本次桌面提醒')}
        </button>
        <button type="button" disabled={state.status === 'OFF'} onClick={control.stop}>
          {t('停止桌面提醒')}
        </button>
      </div>
      <p className="fine-print">
        {t('通知保留设置只管理收件箱的可恢复归档；筛选与桌面提醒不会删除通知、账本或审计。')}
      </p>
    </details>
  );
}
