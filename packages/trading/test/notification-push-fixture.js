import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { createNotificationPushAdapter } from '../../infrastructure/src/notification-push.ts';

export const config = { enabled: true, provider: 'PUSHOVER', recipient: 'PERSONAL_DEVICES' };
export const env = {
  TRADING_AGENT_PUSHOVER_APP_TOKEN: 'A'.repeat(30),
  TRADING_AGENT_PUSHOVER_USER_KEY: 'U'.repeat(30),
};
export const receiver = 'https://api.pushover.net/1/users/validate.json';
export const target = 'https://api.pushover.net/1/messages.json';
export const request = '67798e24-9c97-43bf-9b7d-288c63fcc9f8';
export const success = (url) =>
  Response.json({
    status: 1,
    request,
    ...(url === receiver ? { devices: ['synthetic_device'], licenses: ['Desktop'] } : {}),
  });
export const consent = 'SEND_ONE_GENERIC_NOTICE_TO_PERSONAL_PUSHOVER';
export const notice = { id: 'private-253', revision: 1 };
export const content = {
  read: false,
  title: 'Private title',
  message: 'Private text with account DU123 symbols and amounts',
  createdAt: '2026-11-10T00:00:00.000Z',
};
export function fixture(t, options = {}) {
  const home = mkdtempSync(join(tmpdir(), 'push-fixture-'));
  const path = join(home, 'alerts.sqlite');
  let store = new TradingStore(path);
  let clock = Date.parse('2026-12-10T00:00:00.000Z');
  const now = () => clock;
  const client = new AbortController();
  const human = { actor: 'human', humanSessionId: 'first-private-session', signal: client.signal };
  const calls = [];
  const ports = {
    env: options.env ?? env,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (options.send) return options.send(url, init);
      return success(url);
    },
  };
  function build() {
    return createNotificationPushAdapter(store, now, options.config ?? config, ports);
  }
  store.put('notification', notice.id, content, 0);
  const app = build();
  t.after(() => {
    if (store.db.isOpen) store.close();
    rmSync(home, { recursive: true, force: true });
  });
  const preview = () => app.preview(notice, human);
  const checked = () => ({ ...preview().permit, consent });
  return {
    app,
    client,
    human,
    calls,
    now,
    store,
    preview,
    checked,
    advance: (ms) => (clock += ms),
    other: build,
    reopen() {
      store.close();
      store = new TradingStore(path);
      return build();
    },
  };
}
