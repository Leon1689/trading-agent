#!/usr/bin/env node
import { z } from 'zod';
import { LookupStatusSchema } from '../packages/contracts/src/orders.ts';
import { quantity } from '../packages/domain/src/order-receipt-quantities.ts';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { paperOptions, verifyPaperSession } from './ibkr-paper-read.mjs';
import { ReadOnlyTransport } from '../packages/infrastructure/src/read-transport.ts';
import { recheckPaperOrder } from '../packages/infrastructure/src/ibkr-order-readback.ts';

// Only these values may reach the text shown outside the read-only adapter.
const observed = z
  .string()
  .regex(/^\d{1,16}(?:\.\d{1,6})?$/)
  .refine((x) => Number(x) <= 1000000);
const readback = z.object({
  checkedAt: z
    .union([z.iso.datetime({ precision: 3 }), z.iso.datetime({ precision: 0 })])
    .refine((stamp) => Date.parse(stamp) <= Date.now()),
  order: z.enum(['MATCHED', 'MISSING', 'UNVERIFIED']),
  status: LookupStatusSchema.optional(),
  filled: observed.optional(),
  remaining: observed.optional(),
  validityDiffers: z.boolean().optional(),
  validityUnknown: z.literal(true).optional(),
  detail: z
    .union([
      z.object({ kind: z.enum(['UNAVAILABLE', 'UNVERIFIED']) }),
      z.object({
        kind: z.literal('DETAIL_ONLY'),
        status: LookupStatusSchema,
        validityDiffers: z.boolean(),
      }),
    ])
    .optional(),
  executions: z.enum(['NO_MATCH', 'LINKED', 'UNVERIFIED']),
  quantityCheck: z.union([
    z.strictObject({ state: z.enum(['NO_RECENT_MATCH', 'WINDOW_GAP', 'AMBIGUOUS', 'UNVERIFIED']) }),
    z.strictObject({
      state: z.enum(['AGREES', 'DIFFERS', 'NO_SNAPSHOT']),
      count: z.number().int().positive().max(10000),
      quantity: observed,
    }),
  ]),
});
const terminal = (report) =>
  ['Filled', 'Cancelled', 'Canceled', 'Rejected', 'Expired'].includes(report.status);
function verifiedReport(input) {
  const r = readback.safeParse(input).data;
  if (!r) return null;
  const matched = r.order === 'MATCHED';
  const filled = quantity(r.filled);
  const remaining = quantity(r.remaining);
  if (matched) {
    if (
      !r.status ||
      filled === null ||
      remaining === null ||
      r.validityDiffers === undefined ||
      (r.validityUnknown && r.validityDiffers) ||
      (terminal(r) && remaining !== 0n) ||
      (r.status === 'Filled' && (filled === 0n || filled % 1000000n !== 0n))
    )
      return null;
  } else if (
    r.status !== undefined ||
    filled !== null ||
    remaining !== null ||
    r.validityDiffers !== undefined
  )
    return null;
  if (r.detail && (r.order !== 'MISSING' || (r.detail.validityDiffers && r.validityUnknown)))
    return null;
  const q = r.quantityCheck;
  if ('quantity' in q) {
    const size = quantity(q.quantity);
    if (r.executions !== 'LINKED' || !size) return null;
    const comparison = !matched ? 'NO_SNAPSHOT' : size === filled ? 'AGREES' : 'DIFFERS';
    if (q.state !== comparison) return null;
  } else if (q.state === 'WINDOW_GAP' || q.state === 'NO_RECENT_MATCH') {
    const missing = filled ? 'WINDOW_GAP' : 'NO_RECENT_MATCH';
    if (r.executions !== 'NO_MATCH' || q.state !== missing) return null;
  } else if (r.executions !== 'UNVERIFIED') return null;
  return r;
}
export function needsReconciliation(report) {
  const r = verifiedReport(report);
  return (
    !r ||
    r.order !== 'MATCHED' ||
    !terminal(r) ||
    r.validityDiffers ||
    r.validityUnknown === true ||
    (r.status === 'Rejected' && quantity(r.filled) !== 0n) ||
    !['AGREES', 'NO_RECENT_MATCH'].includes(r.quantityCheck.state)
  );
}
const reminder = '只读查询不会下单、改价或撤单。请勿重复提交。';
export function describeReadback(input) {
  const report = verifiedReport(input);
  if (!report)
    return [
      'IBKR PAPER · 只读复查原单',
      '复查结果缺失或互相矛盾，无法核实，请到 IBKR 核对。',
      reminder,
    ].join('\n');
  const lines = ['IBKR PAPER · 只读复查原单 · 复查完成时间（UTC） ' + report.checkedAt];
  if (report.order === 'MATCHED') {
    lines.push(
      '原单状态 ' + report.status + ' · 成交 ' + report.filled + ' · 剩余 ' + report.remaining,
    );
    if (report.status === 'Rejected' && quantity(report.filled) !== 0n)
      lines.push('列表报告拒绝，但同时有累计成交，请核对正式回单。');
    if (!terminal(report)) lines.push('列表尚未核实终态，须继续对账。');
    if (report.validityUnknown) lines.push('列表缺少有效期，须核对原始回单。');
    if (report.validityDiffers) lines.push('原单和列表有效期不一致，请在 IBKR 核对。');
  } else
    lines.push(
      report.order === 'MISSING' ? '本次列表未查到原单，当前状态未知。' : '本次委托列表无法核实。',
    );
  if (report.detail?.kind === 'DETAIL_ONLY') {
    lines.push('单笔接口单独报告 ' + report.detail.status + '。未获列表印证，只作核对线索。');
    if (report.validityUnknown) lines.push('单笔详情缺少有效期，须核对原始回单。');
    if (report.detail.validityDiffers) lines.push('单笔详情的有效期与原单不一致，请在 IBKR 核对。');
  } else if (report.detail)
    lines.push(
      report.detail.kind === 'UNAVAILABLE' ? '单笔接口暂不可用。' : '单笔详情无法与原委托核实。',
    );
  lines.push(
    report.executions === 'LINKED'
      ? '近期成交有与原单关联的记录，请在 IBKR 核对数量。'
      : report.executions === 'NO_MATCH'
        ? '近期成交未匹配原单，不能据此断定未成交。'
        : '近期成交记录无法核实。',
  );
  if (report.order !== 'MATCHED' || report.executions === 'NO_MATCH')
    lines.push('近期成交仅覆盖当日及前六日。更早的原单请核对当日报表和券商历史状态。');
  const q = report.quantityCheck;
  if (q?.state === 'UNVERIFIED') lines.push('缺少一致的成交身份或数量，未核实终态。');
  if (q?.state === 'AMBIGUOUS') lines.push('成交编号重复或疑似更正，未累加，请核对正式回单。');
  if (q?.state === 'WINDOW_GAP')
    lines.push('委托已有成交，近期窗口没有匹配记录，请核对更长期间的成交回单。');
  if (q && 'quantity' in q) {
    const label =
      q.state === 'AGREES'
        ? '与列表累计成交数量一致。'
        : q.state === 'DIFFERS'
          ? '与列表累计成交数量不一致，请对账。'
          : '缺少可比委托快照，无法核实终态。';
    lines.push('近期 ' + q.count + ' 笔合计 ' + q.quantity + '，' + label);
  }
  lines.push(reminder);
  return lines.join('\n');
}
const messages = {
  READBACK_UNAVAILABLE: '只读核对未完成，请检查本机网关和原模拟账户，切勿重发。',
  LOGIN: '请本人在本机 Gateway 登录原模拟账户，再复查原单。',
  TLS: '本机 HTTPS 证书未通过校验。',
  OPTIONS: '仅接受 --selected-paper --port 端口号。',
  SINGLE_ORIGINAL_REQUIRED: '未找到唯一一笔带券商编号的本机委托，请到收件箱选择原单。',
  IBKR_PAPER_SESSION_REQUIRED: '未确认唯一且已选中的原 PAPER 账户，已停止。',
  PRIVATE_HISTORY: '无法核实本机原单，未改动历史。',
  ENOENT: '未找到此模拟账户的本地订单工作台记录。',
};
export async function recheck(args, signal) {
  try {
    if (!z.array(z.string()).max(3).safeParse(args).success)
      throw Object.assign(new Error('OPTIONS'), { code: 'OPTIONS' });
    const { baseUrl } = paperOptions(['--check', ...args]);
    const id = await verifyPaperSession(baseUrl, signal);
    signal?.throwIfAborted();
    const transport = new ReadOnlyTransport({
      ibkrBaseUrl: baseUrl,
      timeoutMs: 15000,
      maxBytes: 2097152,
      minIntervalMs: 250,
    });
    return await recheckPaperOrder(homedir(), id, {
      get(source, path, params) {
        signal?.throwIfAborted();
        return transport.get(source, path, params, {}, signal);
      },
    });
  } catch (e) {
    signal?.throwIfAborted();
    const code =
      typeof e?.code === 'string' && Object.hasOwn(messages, e.code)
        ? e.code
        : 'READBACK_UNAVAILABLE';
    throw Object.assign(new Error(messages[code]), { code });
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  recheck(process.argv.slice(2))
    .then((report) => {
      console.log(describeReadback(report));
      if (needsReconciliation(report)) process.exitCode = 2;
    })
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
}
