#!/usr/bin/env node
/** Temporary, unaffiliated inbox. One synthetic unread item. No model, account, or scheduled sends. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { startTradingServer } from '../apps/api/server.js';
export async function startAlertDemo() {
  const base = mkdtempSync(join(tmpdir(), 'trading-agent-iphone-test-'));
  let desk;
  let done;
  function shutdown() {
    done ??= (async () => {
      try {
        await desk?.close();
      } finally {
        rmSync(base, { recursive: true, force: true });
      }
    })();
    return done;
  }
  try {
    desk = await startTradingServer({
      home: join(base, 'synthetic'),
      port: 0,
      sessionTtlMs: 3600000,
      config: {
        execution: { mode: 'READ_ONLY' },
        providers: {},
        pi: { enabled: false },
        computer: { files: { read: false, write: false }, shell: { enabled: false, write: false } },
        scheduler: { enabled: false },
        strategyMonitoring: { enabled: false },
        orderMonitoring: { enabled: false },
      },
    });
    const config = desk.runtime.config;
    if (
      config.pi.enabled ||
      config.execution.mode !== 'READ_ONLY' ||
      config.providers.ibkr ||
      config.notificationDelivery?.enabled ||
      config.scheduler.enabled ||
      config.orderMonitoring.enabled ||
      config.strategyMonitoring.enabled
    )
      throw Error('Invalid demo profile');
    desk.runtime.service.store.put(
      'notification',
      'single-phone-demo',
      {
        read: false,
        title: 'iPhone 提醒 · 隔离测试',
        message: '演示文字，未连接任何券商。需在电脑亲自复核才会发出通用提示。',
        createdAt: new Date().toISOString(),
      },
      0,
    );
    const u = new URL(desk.url);
    if (u.protocol !== 'http:' || u.hostname !== '127.0.0.1' || !u.port)
      throw Error('Invalid demo address');
    return { url: desk.url, close: shutdown };
  } catch (error) {
    await shutdown();
    throw error;
  }
}
async function launch() {
  process.umask(0o077);
  if (
    process.argv.length !== 3 ||
    process.argv[2] !== '--open' ||
    process.platform !== 'darwin' ||
    process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0'
  )
    throw Error('Use the local alert demo launcher');
  const demo = await startAlertDemo();
  const stop = () => {
    void demo.close().catch(() => {
      process.exitCode = 1;
    });
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(sig, stop);
  const timer = setTimeout(stop, 3600_000);
  timer.unref();
  try {
    await promisify(execFile)('/usr/bin/open', ['-a', 'Google Chrome', demo.url], {
      timeout: 15000,
    });
    console.log('DESK ' + new URL(demo.url).port);
  } catch (error) {
    await demo.close();
    throw error;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  launch().catch(() => {
    console.error('无法启动独立提醒演练。请检查 Chrome 和本机依赖。');
    process.exitCode = 1;
  });
}
