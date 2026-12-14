import type { NotificationIdentity } from '../../../../../packages/contracts/src/notification-delivery.ts';
export type DeliveryPermission = NotificationPermission | 'unsupported';
export type DeliveryError =
  | 'UNSUPPORTED'
  | 'PERMISSION_DENIED'
  | 'READ_FAILED'
  | 'READ_TIMEOUT'
  | 'DELIVERY_FAILED'
  | 'HISTORY_LIMIT'
  | 'FEED_GAP';
export interface DeliveryState {
  status: 'OFF' | 'STARTING' | 'ACTIVE' | 'FAILED';
  permission: DeliveryPermission;
  error: DeliveryError | null;
  delivered: number;
  shown: number;
  opened: number;
}
export interface DesktopDeliveryPorts {
  permission(): DeliveryPermission;
  requestPermission(): Promise<NotificationPermission>;
  watchPage?(signal: AbortSignal, leave: () => void, recheck: () => void): void;
  read(signal: AbortSignal): Promise<readonly NotificationIdentity[]>;
  show(tag: string, onOpen: () => void, onError: () => void, onShow: () => void): () => void;
  schedule(work: () => void): () => void;
  deadline(work: () => void, milliseconds: number): () => void;
  onOpen(): void;
  changed(state: DeliveryState): void;
}

export const desktopReadTimeoutMs = 30000;
class DeliveryReadTimeout extends Error {}

/** Explicit opt-in for this page lifetime. No storage, push subscription, account or execution port. */
export class DesktopDelivery {
  private readonly ports: DesktopDeliveryPorts;
  private epoch = 0;
  private state: DeliveryState;
  private seen = new Set<string>();
  private cancelTimer?: () => void;
  private watching: AbortController | null = null;
  private reading: AbortController | null = null;
  private notices: Array<() => void> = [];
  constructor(ports: DesktopDeliveryPorts) {
    this.ports = ports;
    this.state = {
      status: 'OFF',
      permission: ports.permission(),
      error: null,
      delivered: 0,
      shown: 0,
      opened: 0,
    };
  }
  snapshot(): DeliveryState {
    return { ...this.state };
  }
  private publish(state: DeliveryState): void {
    this.state = state;
    this.ports.changed(this.snapshot());
  }
  stop(): void {
    this.epoch++;
    this.watching?.abort();
    this.watching = null;
    this.cancelTimer?.();
    this.cancelTimer = undefined;
    this.reading?.abort();
    this.reading = null;
    for (const close of this.notices) {
      try {
        close();
      } catch {
        /* The OS may already have closed it. */
      }
    }
    this.notices = [];
    this.seen.clear();
    this.publish({
      ...this.state,
      status: 'OFF',
      permission: this.ports.permission(),
      error: null,
    });
  }
  private fail(error: DeliveryError): void {
    this.stop();
    this.publish({ ...this.state, status: 'FAILED', error });
  }
  private async readFeed(): Promise<readonly NotificationIdentity[]> {
    const controller = new AbortController();
    this.reading = controller;
    let timedOut = false;
    let cancelDeadline = (): void => {};
    let onAbort = (): void => {};
    const aborted = new Promise<never>((_resolve, reject) => {
      onAbort = () => reject(new Error('Notification read cancelled.'));
      controller.signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      cancelDeadline = this.ports.deadline(() => {
        timedOut = true;
        controller.abort();
      }, desktopReadTimeoutMs);
      const read = async (): Promise<readonly NotificationIdentity[]> => {
        controller.signal.throwIfAborted();
        return this.ports.read(controller.signal);
      };
      // Settle even when a transport ignores cancellation; late results stay observed by the race.
      return await Promise.race([read(), aborted]);
    } catch (error) {
      if (timedOut) throw new DeliveryReadTimeout();
      throw error;
    } finally {
      cancelDeadline();
      controller.signal.removeEventListener('abort', onAbort);
      if (this.reading === controller) this.reading = null;
    }
  }
  async enable(): Promise<void> {
    this.stop();
    const epoch = this.epoch;
    if (this.ports.permission() === 'unsupported') {
      this.fail('UNSUPPORTED');
      return;
    }
    this.publish({
      status: 'STARTING',
      permission: this.ports.permission(),
      error: null,
      delivered: 0,
      shown: 0,
      opened: 0,
    });
    let permission: NotificationPermission;
    try {
      const watch = new AbortController();
      this.watching = watch;
      this.ports.watchPage?.(
        watch.signal,
        () => {
          if (epoch === this.epoch) this.stop();
        },
        () => {
          // Focus can return while the user is still deciding on the permission prompt.
          if (epoch !== this.epoch || (!this.reading && this.state.status !== 'ACTIVE')) return;
          if (this.ports.permission() !== 'granted') this.fail('PERMISSION_DENIED');
        },
      );
      if (epoch !== this.epoch) return;
      permission = await this.ports.requestPermission();
    } catch {
      if (epoch === this.epoch) this.fail('PERMISSION_DENIED');
      return;
    }
    if (epoch !== this.epoch) return;
    if (permission !== 'granted' || this.ports.permission() !== 'granted') {
      this.fail('PERMISSION_DENIED');
      return;
    }
    try {
      const rows = await this.readFeed();
      if (epoch !== this.epoch) return;
      if (this.ports.permission() !== 'granted') {
        this.fail('PERMISSION_DENIED');
        return;
      }
      this.seen = new Set(rows.map((row) => row.id));
      this.publish({
        status: 'ACTIVE',
        permission,
        error: null,
        delivered: 0,
        shown: 0,
        opened: 0,
      });
      this.schedule(epoch);
    } catch (error) {
      if (epoch === this.epoch)
        this.fail(error instanceof DeliveryReadTimeout ? 'READ_TIMEOUT' : 'READ_FAILED');
    }
  }
  private schedule(epoch: number): void {
    if (epoch === this.epoch && this.state.status === 'ACTIVE')
      this.cancelTimer = this.ports.schedule(() => {
        void this.poll();
      });
  }
  async poll(): Promise<void> {
    if (this.state.status !== 'ACTIVE' || this.reading) return;
    const epoch = this.epoch;
    this.cancelTimer?.();
    this.cancelTimer = undefined;
    if (this.ports.permission() !== 'granted') {
      this.fail('PERMISSION_DENIED');
      return;
    }
    let rows: readonly NotificationIdentity[];
    try {
      rows = await this.readFeed();
    } catch (error) {
      if (epoch === this.epoch)
        this.fail(error instanceof DeliveryReadTimeout ? 'READ_TIMEOUT' : 'READ_FAILED');
      return;
    }
    if (epoch !== this.epoch) return;
    if (this.ports.permission() !== 'granted') {
      this.fail('PERMISSION_DENIED');
      return;
    }
    if (rows.length >= 200 && rows.every((row) => !this.seen.has(row.id))) {
      this.fail('FEED_GAP');
      return;
    }
    const added = rows.filter((row) => !this.seen.has(row.id));
    if (this.seen.size + added.length > 10000) {
      this.fail('HISTORY_LIMIT');
      return;
    }
    try {
      for (const row of added) {
        if (epoch !== this.epoch) return;
        this.seen.add(row.id);
        if (row.read) continue;
        const attempt = this.state.delivered + 1;
        this.publish({ ...this.state, delivered: attempt });
        if (epoch !== this.epoch) return;
        let closed = false;
        let opened = false;
        let shown = false;
        const current = (): boolean => {
          if (closed || epoch !== this.epoch || this.state.status !== 'ACTIVE') return false;
          if (this.ports.permission() !== 'granted') {
            this.fail('PERMISSION_DENIED');
            return false;
          }
          return true;
        };
        const dismiss = this.ports.show(
          `trading-notice-${epoch}-${attempt}`,
          () => {
            if (!current() || opened) return;
            opened = true;
            this.publish({ ...this.state, opened: this.state.opened + 1 });
            if (current()) this.ports.onOpen();
          },
          () => {
            if (current()) this.fail('DELIVERY_FAILED');
          },
          () => {
            if (!current() || shown) return;
            shown = true;
            this.publish({ ...this.state, shown: this.state.shown + 1 });
          },
        );
        const close = (): void => {
          closed = true;
          dismiss();
        };
        if (epoch !== this.epoch) {
          close();
          return;
        }
        this.notices.push(close);
        if (this.notices.length > 40) this.notices.shift()?.();
      }
    } catch {
      if (epoch === this.epoch) this.fail('DELIVERY_FAILED');
      return;
    }
    this.schedule(epoch);
  }
}
