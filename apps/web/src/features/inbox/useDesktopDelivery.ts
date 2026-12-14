import type { Translate } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ApiClient } from '../../shared/api.ts';
import { NotificationFeedSchema } from '../../../../../packages/contracts/src/notification-delivery.ts';
import { DesktopDelivery } from './desktop-delivery.ts';
import type { DeliveryState } from './desktop-delivery.ts';
import { watchDesktopPage } from './notification-lifecycle.ts';
export interface DeliveryControl {
  state: DeliveryState;
  enable(): Promise<void>;
  stop(): void;
}
export function useDesktopDelivery(
  client: ApiClient,
  active: boolean,
  onOpen: () => void,
  translate: Translate,
): DeliveryControl {
  const copy = useRef(translate);
  copy.current = translate;
  const open = useRef(onOpen);
  open.current = onOpen;
  const [state, setState] = useState<DeliveryState>({
    status: 'OFF',
    permission: 'unsupported',
    error: null,
    delivered: 0,
    shown: 0,
    opened: 0,
  });
  const [delivery] = useState(
    () =>
      new DesktopDelivery({
        permission: () =>
          typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
        requestPermission: () => Notification.requestPermission(),
        watchPage: (signal, leave, recheck) =>
          watchDesktopPage(
            window,
            () => navigator.permissions.query({ name: 'notifications' }),
            signal,
            leave,
            recheck,
          ),
        read: async (signal) =>
          (
            await client.get(
              '/api/inbox/notifications?limit=200&offset=0',
              NotificationFeedSchema,
              signal,
            )
          ).items,
        show: (tag, onClick, onError, onShow) => {
          const notice = new Notification('trading agent', {
            body: copy.current('有新的研究或订单状态通知。打开工作台查看。'),
            tag,
          });
          notice.onshow = onShow;
          notice.onclick = onClick;
          notice.onerror = onError;
          return () => {
            notice.onshow = null;
            notice.onclick = null;
            notice.onerror = null;
            notice.close();
          };
        },
        schedule: (work) => {
          const timer = setTimeout(work, 30000);
          return () => clearTimeout(timer);
        },
        deadline: (work, milliseconds) => {
          const timer = setTimeout(work, milliseconds);
          return () => clearTimeout(timer);
        },
        onOpen: () => {
          globalThis.focus?.();
          open.current();
        },
        changed: setState,
      }),
  );
  useEffect(() => {
    setState(delivery.snapshot());
    return () => delivery.stop();
  }, [delivery]);
  useEffect(() => {
    if (!active) delivery.stop();
  }, [active, delivery]);
  return {
    state,
    enable: () => (active ? delivery.enable() : Promise.resolve()),
    stop: () => delivery.stop(),
  };
}
