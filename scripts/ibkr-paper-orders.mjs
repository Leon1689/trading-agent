#!/usr/bin/env node
// Separate, intentional opt-in. Only the existing interactive web flow can approve a request.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify, isDeepStrictEqual } from 'node:util';
import { ConversionLimitSchema } from '../packages/contracts/src/conversion-policy.ts';
import { paperOptions, verifyPaperSession } from './ibkr-paper-read.mjs';
import { isIbkrPaperAccountId } from '../packages/contracts/src/account-id.ts';
import { DeploymentConfigurationSchema } from '../packages/contracts/src/deployment-config.ts';
import { PaperOrderSchema } from '../packages/contracts/src/ibkr-paper.ts';

function refuse(code) {
  throw Object.assign(new Error(code), { code });
}
export function orderOptions(input) {
  const argv = [...input];
  if (argv.shift() !== '--authorize-selected-paper') refuse('OPTIONS');
  const amend = argv[0] === '--allow-price-change';
  if (amend) argv.shift();
  if (argv.shift() !== '--port' || !argv.length) refuse('OPTIONS');
  const { baseUrl } = paperOptions(['--workbench', '--selected-paper', '--port', argv.shift()]);
  const open = argv[0] === '--open';
  if (open) argv.shift();
  let draft = null;
  if (argv[0] === '--buy-draft' && argv.length === 5) {
    const [, symbol, contract, units, limitPrice] = argv;
    if (
      !/^[A-Z][A-Z0-9.-]{0,23}$/.test(symbol) ||
      !/^[1-9]\d{0,11}$/.test(contract) ||
      !/^[1-9]\d{0,5}$/.test(units) ||
      !/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(limitPrice) ||
      Number(limitPrice) <= 0
    )
      refuse('DRAFT');
    draft = {
      symbol,
      conid: Number(contract),
      quantity: Number(units),
      limitPrice,
      side: 'BUY',
      positionEffect: 'OPEN',
      assetClass: 'STOCK',
      currency: 'USD',
      type: 'LIMIT',
      timeInForce: 'DAY',
      session: 'REGULAR',
    };
  } else if (argv.length) refuse('OPTIONS');
  return { baseUrl, amend, open, draft };
}
export function orderProfile(argv, accountId, conversion) {
  const { baseUrl, amend, draft } = orderOptions(argv);
  if (
    conversion !== undefined &&
    (draft ||
      !ConversionLimitSchema.safeParse(conversion).success ||
      conversion.accountId !== accountId)
  )
    refuse('IDENTITY');
  if (!isIbkrPaperAccountId(accountId)) refuse('IBKR_PAPER_SESSION_REQUIRED');
  return DeploymentConfigurationSchema.parse({
    providers: { ibkr: { baseUrl, accountIds: [accountId], paperOnly: true } },
    execution: {
      mode: 'IBKR_PAPER',
      ibkr: {
        environment: 'PAPER',
        baseUrl,
        requireSingleAccount: true,
        accountIds: [accountId],
        ...(amend ? { amendmentAccountIds: [accountId] } : {}),
        ...(conversion ? { conversionLimits: [conversion] } : {}),
      },
    },
    computer: { files: { read: false, write: false }, shell: { enabled: false, write: false } },
    pi: { enabled: false },
    scheduler: { enabled: false },
    orderMonitoring: { enabled: false },
    strategyMonitoring: { enabled: false },
  });
}
function privateDirectory(path) {
  if (!existsSync(path)) mkdirSync(path, { mode: 0o700 });
  const stat = lstatSync(path);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    (stat.mode & 0o077) !== 0 ||
    (process.getuid && stat.uid !== process.getuid())
  )
    refuse('HOME');
}
export function orderHome(root, accountId) {
  if (!isIbkrPaperAccountId(accountId)) refuse('IDENTITY');
  const folder = join(realpathSync(root), '.trading-agent-ibkr-paper');
  privateDirectory(folder);
  // Do not put a brokerage identifier in a command, filename or browser address.
  const path = join(folder, createHash('sha256').update(accountId).digest('hex'));
  privateDirectory(path);
  if (existsSync(join(path, 'config.json'))) refuse('HOME');
  for (const name of ['workbench.sqlite', 'ledger.sqlite', 'sessions']) {
    const file = join(path, name);
    if (existsSync(file) && lstatSync(file).isSymbolicLink()) refuse('HOME');
  }
  return path;
}
export function addLocalDraft(orders, accountId, draft) {
  if (!draft) return 'NONE';
  const fields = PaperOrderSchema.parse({ ...draft, accountId });
  // Reopening an existing session must not duplicate or reissue a prior draft.
  if (orders.list().length !== 0) return 'RESUMED';
  const created = orders.upsert({ fields }, { actor: 'model' });
  if (
    created.mode !== 'IBKR_PAPER' ||
    created.state.kind !== 'READY' ||
    created.fields.accountId !== accountId
  )
    refuse('DRAFT');
  return 'CREATED';
}

export function validateOrderDesk(runtime, argv, accountId, conversion) {
  const expected = orderProfile(argv, accountId, conversion);
  const { execution, providers, pi, scheduler, orderMonitoring, strategyMonitoring, computer } =
    runtime;
  if (
    execution.mode !== 'IBKR_PAPER' ||
    !isDeepStrictEqual(execution.ibkr, expected.execution.ibkr) ||
    !providers.ibkr?.paperOnly ||
    providers.ibkr.baseUrl !== expected.providers.ibkr.baseUrl ||
    !isDeepStrictEqual(providers.ibkr.accountIds, [accountId]) ||
    pi.enabled ||
    scheduler.enabled ||
    orderMonitoring.enabled ||
    strategyMonitoring.enabled ||
    computer.shell.enabled ||
    computer.files.read ||
    computer.files.write
  )
    refuse('IDENTITY');
}

// A native startup review can narrow this local process to the one displayed PAPER account.
// A startup grant never creates an order, a confirmation card or a reply to a broker warning.
export async function openOrderDesk(input, mobile, reviewStartup, signal) {
  const argv = [...input];
  const { baseUrl, draft } = orderOptions(argv);
  if (reviewStartup !== undefined && (typeof reviewStartup !== 'function' || draft || mobile))
    refuse('OPTIONS');
  const accountId = await verifyPaperSession(baseUrl, signal);
  signal?.throwIfAborted();
  const conversion = await reviewStartup?.(accountId);
  signal?.throwIfAborted();
  // A native review can remain open across a switch on the local Gateway. Compare the full ID.
  if (reviewStartup && (await verifyPaperSession(baseUrl, signal)) !== accountId)
    refuse('ACCOUNT_CHANGED');
  signal?.throwIfAborted();
  const config = orderProfile(argv, accountId, conversion);
  const { startTradingServer } = await import('../apps/api/server.js');
  signal?.throwIfAborted();
  const home = orderHome(homedir(), accountId);
  const server = await startTradingServer({ home, config, port: 0, mobile });
  try {
    signal?.throwIfAborted();
    validateOrderDesk(server.runtime.config, argv, accountId, conversion);
    const result = addLocalDraft(server.runtime.service.trades, accountId, draft);
    return { url: server.url, draft: result, close: () => server.close() };
  } catch (error) {
    await server.close();
    throw error;
  }
}
async function main(argv) {
  const opts = orderOptions(argv);
  if (opts.open && process.platform !== 'darwin') refuse('OPTIONS');
  process.umask(0o077);
  const app = await openOrderDesk(argv);
  let closing;
  const stop = () => {
    closing ??= app.close().catch(() => {
      process.exitCode = 1;
    });
    return closing;
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(sig, stop);
  try {
    const u = new URL(app.url);
    if (
      u.protocol !== 'http:' ||
      !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) ||
      !u.port
    )
      refuse('IDENTITY');
    console.log('IBKR PAPER 模拟订单工作台 · 独立本机记录 · LIVE 已关闭');
    if (app.draft === 'CREATED') console.log('已创建一份本机草案。尚未预览或发送。');
    if (app.draft === 'RESUMED') console.log('已恢复历史订单，未新建草案。请先核对原单。');
    console.log(
      '在「持仓简报」选择账户，然后在「收件箱」核对订单。未建草案时可从「对话 → 研究与交易任务 → 拟定订单」开始。',
    );
    console.log(
      '每次交易动作和警告答复均需本人在界面确认。退出工作台不会撤单。按 Ctrl+C 关闭。请勿分享启动链接。',
    );
    if (opts.open) await promisify(execFile)('/usr/bin/open', [app.url], { timeout: 15000 });
    else console.log('Open: ' + app.url);
  } catch (e) {
    await stop();
    throw e;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    const messages = {
      OPTIONS:
        '请显式指定 --authorize-selected-paper [--allow-price-change] --port 5001 [--open] [--buy-draft 股票代码 合约ID 股数 限价]。',
      LOGIN: '请由本人在本机 Gateway 登录 Paper，再启动订单工作台。',
      IBKR_PAPER_SESSION_REQUIRED: '未确认唯一且已选中的 IBKR 模拟账户。已停止。',
      IDENTITY: '模拟账户或权限核对失败。已停止。',
      TLS: '必须启用 HTTPS 证书校验。',
      HOME: '独立订单目录存在非预期配置或权限。请保留原记录并检查目录。',
      DRAFT: '无法确认本机草案，请核对参数和现有记录。',
    };
    console.error(
      Object.hasOwn(messages, error?.code)
        ? messages[error.code]
        : '工作台未能启动。请核对登录、网关端口、证书、应用依赖及前端构建。',
    );
    process.exitCode = 1;
  });
}
