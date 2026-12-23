#!/usr/bin/env node
// A deliberate, single-account, read-only PAPER check. No execution adapter or login automation.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { IbkrPaperAccountIdSchema } from '../packages/contracts/src/account-id.ts';
import { SessionAccountListSchema } from '../packages/contracts/src/account-activity.ts';
import { ReadOnlyTransport } from '../packages/infrastructure/src/read-transport.ts';
import { createProviders } from '../packages/infrastructure/src/read-providers.ts';
import { accountActivity } from '../packages/application/src/account-activity.ts';
import { AccountReadService } from '../packages/application/src/accounts.ts';
import { randomUUID } from 'node:crypto';
import { decodeWireJson } from '../packages/contracts/src/wire-json.ts';
import { isDeepStrictEqual } from 'node:util';

function refuse(code) {
  throw Object.assign(new Error(code), { code });
}
export function paperOptions(argv) {
  const mode = argv[0];
  if (
    !['--check', '--workbench'].includes(mode) ||
    argv[1] !== '--selected-paper' ||
    !(argv.length === 2 || (argv.length === 4 && argv[2] === '--port'))
  )
    refuse('OPTIONS');
  const raw = argv[3] ?? '5000';
  if (!/^[1-9][0-9]{0,4}$/.test(raw) || Number(raw) > 65535 || Number(raw) < 1024)
    refuse('OPTIONS');
  return { mode, baseUrl: 'https://localhost:' + raw + '/v1/api' };
}
export function selectedPaperAccount(identity) {
  const s = SessionAccountListSchema.safeParse(identity);
  if (
    !s.success ||
    s.data.isPaper !== true ||
    s.data.accounts.length !== 1 ||
    !IbkrPaperAccountIdSchema.safeParse(s.data.selectedAccount).success
  )
    refuse('IBKR_PAPER_SESSION_REQUIRED');
  return s.data.selectedAccount;
}
export function paperProfile(baseUrl, identity) {
  return readConfiguration(baseUrl, selectedPaperAccount(identity));
}
function readConfiguration(baseUrl, accountId) {
  if (!IbkrPaperAccountIdSchema.safeParse(accountId).success) refuse('IDENTITY');
  verifyBase(baseUrl);
  return {
    providers: { ibkr: { baseUrl, accountIds: [accountId], paperOnly: true } },
    execution: { mode: 'READ_ONLY' },
    pi: { enabled: false },
    scheduler: { enabled: false },
    strategyMonitoring: { enabled: false },
    orderMonitoring: { enabled: false },
    computer: { files: { read: false, write: false }, shell: { enabled: false, write: false } },
  };
}
function verifyBase(baseUrl) {
  const { baseUrl: verified } = paperOptions([
    '--check',
    '--selected-paper',
    '--port',
    new URL(baseUrl).port,
  ]);
  if (verified !== baseUrl) refuse('OPTIONS');
}
// The selected account is pinned in memory for this process only. Do not switch accounts or
// modify any existing application's config, watch lists, approvals, records or connection policy.
export async function discoverPaper(argv, signal) {
  const { mode, baseUrl } = paperOptions(argv);
  const id = await verifyPaperSession(baseUrl, signal);
  return { mode, config: readConfiguration(baseUrl, id) };
}
export async function verifyPaperSession(baseUrl, signal) {
  signal?.throwIfAborted();
  verifyBase(baseUrl);
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') refuse('TLS');
  const deadline = AbortSignal.timeout(15000);
  const res = await fetch(baseUrl + '/iserver/auth/status', {
    method: 'POST',
    headers: { accept: 'application/json', 'user-agent': 'trading-agent/3.5.0' },
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
  });
  if (!res.ok) {
    await res.body?.cancel();
    refuse('LOGIN');
  }
  const reader = res.body?.getReader();
  if (!reader) refuse('LOGIN');
  const parts = [];
  let bytes = 0;
  try {
    for (;;) {
      const v = await reader.read();
      if (v.done) break;
      bytes += v.value.length;
      if (bytes > 65536) refuse('LOGIN');
      parts.push(v.value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const state = decodeWireJson(Buffer.concat(parts));
  if (state?.authenticated !== true || state?.connected !== true || state?.competing !== false)
    refuse('LOGIN');
  const transport = new ReadOnlyTransport({
    ibkrBaseUrl: baseUrl,
    timeoutMs: 15000,
    maxBytes: 2097152,
    minIntervalMs: 250,
  });
  const accounts = await transport.get('ibkr', '/iserver/accounts', {}, {}, signal);
  const selected = selectedPaperAccount(accounts);
  // The per-provider timer is local to each instance. Respect pacing across the handoff too.
  await wait(5200, undefined, { signal });
  return selected;
}
function validateReadProfile(config) {
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') refuse('TLS');
  const ibkr = config?.providers?.ibkr;
  if (!ibkr?.paperOnly || !Array.isArray(ibkr.accountIds)) refuse('IDENTITY');
  const expected = readConfiguration(ibkr.baseUrl, ibkr.accountIds[0]);
  if (!isDeepStrictEqual(config, expected)) refuse('IDENTITY');
  return expected;
}
export async function checkSnapshot(input) {
  const config = validateReadProfile(input);
  const provider = createProviders(config.providers, { env: {} });
  const accountId = config.providers.ibkr.accountIds[0];
  const ctx = { actor: 'model', allowedScopes: ['broker', 'portfolio'] };
  const app = new AccountReadService({
    broker: {
      accounts: (signal) => provider.request('broker.accounts', {}, { signal }),
      snapshot: (id, signal) => provider.request('broker.snapshot', { accountId: id }, { signal }),
    },
    allowedAccountIds: () => provider.readAccountIds(),
    snapshots: { create: (v) => Object.freeze({ ...v, id: randomUUID(), revision: 1 }) },
    fail: (code) => Object.assign(new Error(code), { code }),
  });
  const list = await app.list(ctx);
  if (
    list.source !== 'ibkr' ||
    list.accessMode !== 'READ_ONLY' ||
    list.data.length !== 1 ||
    list.data[0].accountId !== accountId
  )
    refuse('IDENTITY');
  const snapshot = await app.capture({ accountId }, ctx);
  const a = accountActivity(
    snapshot,
    { accountId, selectionRevision: 1, allowedScopes: ctx.allowedScopes },
    { configuredIBKR: true, executionPolicy: 'READ_ONLY' },
    Date.now(),
  );
  if (
    a.environment !== 'PAPER' ||
    a.source !== 'ibkr' ||
    !a.session?.selected ||
    !a.session.listed ||
    a.accessMode !== 'READ_ONLY' ||
    a.tradingAuthority !== false ||
    a.liveWritesAllowed !== false ||
    snapshot.strategyLedgerUpdated !== false
  )
    refuse('IDENTITY');
  return activitySummary(a);
}
// Aggregate coverage only. Do not export broker IDs, raw warning text, symbols, balances or timestamps of individual fills.
export function activitySummary(a) {
  const visible = (k) => (a.coverage[k] === 'UNAVAILABLE' ? null : a[k].length);
  const field = (k) => a.funds.some((x) => x.kind === k && x.value !== null && x.currency !== null);
  const limited = a.warnings.some((x) =>
    /truncated|excluded|unattributed|not_confirmed_as_snapshot/.test(x),
  );
  const dated = (section) =>
    visible(section) === null
      ? null
      : a[section].filter(
          (row) =>
            row.asOf &&
            Number.isFinite(Date.parse(row.asOf)) &&
            Date.parse(row.asOf) <= Date.parse(a.receivedAt),
        ).length;
  const summary = {
    environment: a.environment,
    access: a.accessMode,
    receivedAt: a.receivedAt,
    cash: a.cash.some((x) => x.cash !== null && x.currency !== null),
    availableFunds: field('AVAILABLE_FUNDS'),
    buyingPower: field('BUYING_POWER'),
    positions: visible('positions'),
    datedPositions: dated('positions'),
    datedOrders: dated('orders'),
    datedTrades: dated('executions'),
    tradesWithCommission:
      visible('executions') === null
        ? null
        : a.executions.filter((x) => x.commission != null && x.currency != null).length,
    positionsComplete: a.coverage.positions === 'REPORTED_COMPLETE',
    orders: visible('orders'),
    trades: visible('executions'),
    limited,
    orderSnapshotPending: a.warnings.includes('orders_not_confirmed_as_snapshot'),
    excluded: a.warnings.some((v) => /excluded|unattributed/.test(v)),
    truncated: a.warnings.some((v) => v.includes('truncated')),
  };
  // Never log account numbers, holdings, balances, URLs with credentials, or upstream responses.
  return summary;
}
export async function openWorkbench(input, mobile, signal) {
  signal?.throwIfAborted();
  const config = validateReadProfile(input);
  const { startTradingServer } = await import('../apps/api/server.js');
  signal?.throwIfAborted();
  const directory = mkdtempSync(join(tmpdir(), 'trading-agent-paper-'));
  let app;
  try {
    app = await startTradingServer({ home: join(directory, 'isolated'), config, port: 0, mobile });
    signal?.throwIfAborted();
    if (
      app.runtime.config.execution.mode !== 'READ_ONLY' ||
      app.runtime.config.execution.ibkr ||
      app.runtime.config.providers.ibkr?.paperOnly !== true
    )
      refuse('IDENTITY');
    let done = false;
    return {
      url: app.url,
      async close() {
        if (done) return;
        done = true;
        try {
          await app.close();
        } finally {
          rmSync(directory, { recursive: true, force: true });
        }
      },
    };
  } catch (e) {
    try {
      await app?.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
    throw e;
  }
}
function printCheck(v) {
  const ok =
    v.cash &&
    v.buyingPower &&
    v.availableFunds &&
    v.positionsComplete &&
    v.trades !== null &&
    v.orders !== null &&
    !v.limited;
  const flag = (n) => (n ? '已读取' : '未提供有效金额');
  const size = (n) => (n === null ? '暂不可用' : String(n) + ' 条');
  console.log(
    'IBKR · PAPER · READ_ONLY　' +
      new Date(v.receivedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) +
      '（北京时间）',
  );
  console.log(
    '现金　' +
      flag(v.cash) +
      '　·　可用资金　' +
      flag(v.availableFunds) +
      '　·　购买力　' +
      flag(v.buyingPower),
  );
  console.log(
    '持仓　' + size(v.positions) + '　·　分页完成　' + (v.positionsComplete ? '是' : '未确认'),
  );
  console.log('本次可见委托　' + size(v.orders) + '　·　近期可见成交　' + size(v.trades));
  if (v.orderSnapshotPending) console.log('IBKR 暂未确认完整委托快照，空列表不能证明没有挂单。');
  if (v.excluded) console.log('部分记录无法核实账户归属，已排除。');
  if (v.truncated) console.log('部分记录超出本次读取上限。');
  console.log('委托仅限当前会话。成交查询范围为当日及前六天，各项时间可能不同。');
  const ratio = (part, all) => (all === null ? '不可用' : all === 0 ? '无记录' : part + '/' + all);
  console.log(
    '有来源时间且不晚于接收时间 · 持仓 ' +
      ratio(v.datedPositions, v.positions) +
      ' · 委托 ' +
      ratio(v.datedOrders, v.orders) +
      ' · 成交 ' +
      ratio(v.datedTrades, v.trades),
  );
  console.log('有佣金和币种的成交 ' + ratio(v.tradesWithCommission, v.trades));
  console.log(ok ? '只读连接检查通过。' : '只读连接成功，部分数据未能完整核对。');
  if ([v.positions, v.orders, v.trades].some((n) => n === null || n === 0))
    console.log('持仓、委托或成交缺少非空样本，仍需独立验收。');
  if (!ok) process.exitCode = 2;
}
async function main(argv) {
  const { config, mode } = await discoverPaper(argv);
  if (mode === '--check') {
    printCheck(await checkSnapshot(config));
    return;
  }
  const server = await openWorkbench(config);
  const stop = async () => {
    try {
      await server.close();
    } catch {
      process.exitCode = 1;
    }
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(sig, stop);
  console.log('IBKR PAPER 只读工作台。关闭前请按 Ctrl+C 结束临时实例。请勿分享登录链接。');
  console.log('Open: ' + server.url);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    const hint = {
      OPTIONS:
        '参数格式：--check 或 --workbench，后接 --selected-paper [--port 5001]。只使用本机 HTTPS。',
      LOGIN: '请先在本机 Gateway 登录 Paper，并确认会话有效。不会自动登录或抢占会话。',
      IBKR_PAPER_SESSION_REQUIRED: '须明确选中唯一且有效的 IBKR 模拟账户。已停止读取。',
      ACCOUNT_UNAVAILABLE: '模拟账户目前不可用，请重新核对网关。',
      IDENTITY: '无法确认账户归属、模拟环境或只读权限，已停止。',
      AUTH_REQUIRED: '网关认证已失效，请在官方本地页面重新登录。',
      RATE_LIMITED: '已达到请求频率限制，请稍后重试。',
      TLS: '拒绝关闭 TLS 验证。请使用进程专用信任证书。',
    };
    const reason = hint[e?.code] || '检查未完成。请核对端口、网关、受信证书、项目依赖和前端构建。';
    console.error(reason);
    process.exitCode = 1;
  });
}
