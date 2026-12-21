#!/usr/bin/env node
// Local macOS launcher. No model, keychain, mobile service, automatic login or trading command.
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline';
import { z } from 'zod';
import { parseWireJson } from '../packages/contracts/src/wire-json.ts';
import { FxTargetSchema } from '../packages/contracts/src/conversion-policy.ts';
import { discoverPaper, openWorkbench, paperOptions } from './ibkr-paper-read.mjs';
import { openOrderDesk } from './ibkr-paper-orders.mjs';
import { recheck, describeReadback } from './ibkr-paper-recheck.mjs';

function refuse(code) {
  throw Object.assign(new Error(code), { code });
}
const dollars = z.string().regex(/^(?:0|[1-9]\d{0,10})(?:\.\d{1,2})?$/);
function minor(text) {
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole + fraction.padEnd(2, '0')).toString();
}
const conversion = z
  .strictObject({
    authorizeUsdConversion: z.literal(true),
    target: FxTargetSchema,
    maxDailyDebit: dollars,
    feeReserve: dollars,
    keepCash: dollars,
  })
  .refine((x) => BigInt(minor(x.maxDailyDebit)) > BigInt(minor(x.feeReserve)));
const port = z.string();
const planSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('READ_ONLY'), port }),
  z.strictObject({ mode: z.literal('RECHECK'), port }),
  z.strictObject({
    mode: z.literal('ORDERS'),
    port,
    authorizeSelectedPaper: z.literal(true),
    allowPriceChange: z.boolean(),
    conversion: conversion.optional(),
  }),
]);
export function desktopPlan(text) {
  try {
    if (typeof text !== 'string' || Buffer.byteLength(text) > 2048) refuse('OPTIONS');
    const plan = planSchema.parse(parseWireJson(text));
    paperOptions(['--check', '--selected-paper', '--port', plan.port]);
    return plan;
  } catch {
    refuse('OPTIONS');
  }
}
async function reviewAccess(plan, accountId, ask) {
  const fx = plan.conversion;
  const message = [
    '仅本机 Gateway 的唯一 PAPER 账户 · 尾号 ' + accountId.slice(2).slice(-4),
    '打开模拟订单记录，可拟单、提交和撤单。' +
      (plan.allowPriceChange
        ? '本次允许改价，仅限符合条件且已核实未成交的委托，买价调低、卖价调高。'
        : '改价关闭。'),
    fx
      ? '允许 USD 换 ' +
        fx.target +
        '。滚动 24 小时上限 ' +
        fx.maxDailyDebit +
        ' 美元，每次费用预留 ' +
        fx.feeReserve +
        ' 美元，保留现金 ' +
        fx.keepCash +
        ' 美元。'
      : '换汇关闭。',
    '每笔操作和每次警告答复仍需你在工作台确认。退出不会撤单。',
  ].join('\n');
  if ((await ask(message)) !== true) refuse('DECLINED');
  if (!fx) return undefined;
  return {
    accountId,
    source: 'USD',
    targets: [fx.target],
    maxDailyDebitMinor: minor(fx.maxDailyDebit),
    feeReserveMinor: minor(fx.feeReserve),
    keepCashMinor: minor(fx.keepCash),
  };
}
export async function launchDesktop(
  text,
  ask,
  services = { discoverPaper, openWorkbench, recheck, openOrderDesk },
  signal,
) {
  signal?.throwIfAborted();
  const plan = desktopPlan(text);
  const selected = ['--selected-paper', '--port', plan.port];
  if (plan.mode === 'RECHECK') {
    const report = await services.recheck(selected, signal);
    signal?.throwIfAborted();
    return { report: describeReadback(report) };
  }
  if (plan.mode === 'READ_ONLY') {
    const { config } = await services.discoverPaper(['--workbench', ...selected], signal);
    signal?.throwIfAborted();
    return { desk: await services.openWorkbench(config, undefined, signal) };
  }
  const args = [
    '--authorize-selected-paper',
    ...(plan.allowPriceChange ? ['--allow-price-change'] : []),
    '--port',
    plan.port,
  ];
  return {
    desk: await services.openOrderDesk(
      args,
      undefined,
      (id) => reviewAccess(plan, id, ask),
      signal,
    ),
  };
}
export function validateOrigin(address) {
  const url = new URL(address);
  if (
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    !url.port ||
    url.username ||
    url.password ||
    url.pathname !== '/auth' ||
    url.hash ||
    url.searchParams.size !== 1 ||
    !url.searchParams.get('token')
  )
    refuse('IDENTITY');
  return url.port;
}
export function failureMessage(error) {
  const messages = {
    OPTIONS: '请检查本机端口和选项。换汇金额用美元，最多两位小数。上限须大于费用预留。',
    DECLINED: '已取消启动。未打开订单工作台。',
    TLS: '请核对本机 Gateway 的 HTTPS 证书。',
    LOGIN: '请先在本机 Gateway 登录 PAPER 并核对会话。不会自动登录或接管会话。',
    SINGLE_ORIGINAL_REQUIRED: '本机未找到唯一原单。请打开模拟订单工作台，在收件箱逐笔核对。',
    ACCOUNT_CHANGED: '核对期间模拟账户已切换。未打开订单工作台，请重新核对本次权限。',
    PRIVATE_HISTORY: '本机历史无法核实，未改动记录。',
    ENOENT: '未找到此模拟账户的本机订单记录。请核对原模拟账户，切勿重复提交。',
    READBACK_UNAVAILABLE: '只读核对未完成，请检查本机网关和原模拟账户，切勿重发。',
    HOME: '请检查该 PAPER 账户的本机目录权限和配置。',
    IBKR_PAPER_SESSION_REQUIRED: '请在本机 Gateway 选中唯一的 PAPER 账户。已停止。',
    BROWSER: '请检查 Google Chrome，然后重新打开工作台。',
  };
  return Object.hasOwn(messages, error?.code)
    ? messages[error.code]
    : '未能完成。请核对本机 Gateway 端口、证书、PAPER 登录和工作台占用。';
}
const send = (event) => process.stdout.write(JSON.stringify(event) + '\n');
async function main() {
  if (process.platform !== 'darwin' || process.argv.length !== 2 || process.stdin.isTTY)
    refuse('OPTIONS');
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') refuse('TLS');
  process.umask(0o077);
  return runDesktop({
    stdin: process.stdin,
    events: process,
    send,
    openBrowser: (url, signal) =>
      promisify(execFile)('/usr/bin/open', ['-a', 'Google Chrome', url], {
        timeout: 15000,
        signal,
      }),
  });
}

// The native pipe and process signals own one lifetime, including startup and browser launch.
// Never race a service constructor against cancellation: always await and close a late service.
export async function runDesktop({ stdin, events, send, openBrowser, services }) {
  const controller = new AbortController();
  const { signal } = controller;
  const stop = () => controller.abort();
  const input = createInterface({ input: stdin, crlfDelay: Infinity, terminal: false, signal });
  const lines = input[Symbol.asyncIterator]();
  const interrupts = ['SIGTERM', 'SIGINT', 'SIGHUP'];
  for (const name of interrupts) events.on(name, stop);
  input.once('close', stop);
  let desk;
  try {
    const start = await lines.next();
    if (signal.aborted || start.done) return;
    const ask = async (message) => {
      if (signal.aborted) return false;
      send({ kind: 'REVIEW', message });
      const reply = await lines.next();
      return !signal.aborted && !reply.done && reply.value === 'OPEN_PAPER_DESK';
    };
    const result = await launchDesktop(start.value, ask, services, signal);
    desk = result.desk;
    if (signal.aborted) return;
    if (result.report) {
      send({ kind: 'REPORT', message: result.report });
      return;
    }
    const port = validateOrigin(desk.url);
    try {
      await openBrowser(desk.url, signal);
    } catch {
      refuse('BROWSER');
    }
    if (signal.aborted) return;
    send({ kind: 'DESK', port });
    if (!signal.aborted) await once(signal, 'abort');
  } catch (error) {
    if (!signal.aborted) throw error;
  } finally {
    stop();
    try {
      await desk?.close();
    } finally {
      for (const name of interrupts) events.off(name, stop);
    }
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    send({ kind: 'FAILURE', message: failureMessage(error) });
    process.exitCode = 1;
  });
}
