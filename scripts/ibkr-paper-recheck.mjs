#!/usr/bin/env node
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { paperOptions, verifyPaperSession } from './ibkr-paper-read.mjs';
import { ReadOnlyTransport } from '../packages/infrastructure/src/read-transport.ts';
import { recheckPaperOrder } from '../packages/infrastructure/src/ibkr-order-readback.ts';

const terminal = (report) =>
  ['Filled', 'Cancelled', 'Canceled', 'Rejected', 'Expired'].includes(report.status);
export function needsReconciliation(report) {
  return (
    report.order !== 'MATCHED' ||
    !terminal(report) ||
    report.validityDiffers !== false ||
    report.validityUnknown === true ||
    (report.status === 'Rejected' && !/^0(?:\.0+)?$/.test(report.filled)) ||
    !['AGREES', 'NO_RECENT_MATCH'].includes(report.quantityCheck?.state) ||
    report.executions === 'UNVERIFIED'
  );
}
export function describeReadback(report) {
  const lines = ['IBKR PAPER · 只读复查原单 · ' + report.checkedAt];
  if (report.order === 'MATCHED') {
    lines.push(
      '原单状态 ' + report.status + ' · 成交 ' + report.filled + ' · 剩余 ' + report.remaining,
    );
    if (!terminal(report)) lines.push('列表尚未核实终态，须继续对账。');
    if (report.validityUnknown) lines.push('列表缺少有效期，须核对原始回单。');
    if (report.validityDiffers) lines.push('原单和列表有效期不一致，请在 IBKR 核对。');
  } else
    lines.push(
      report.order === 'MISSING' ? '本次列表未查到原单，当前状态未知。' : '本次委托列表无法核实。',
    );
  if (report.detail?.kind === 'DETAIL_ONLY') {
    lines.push('单笔接口单独报告 ' + report.detail.status + '。未获列表印证，只作核对线索。');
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
  lines.push('只读查询不会下单、改价或撤单。请勿重复提交。');
  return lines.join('\n');
}
export async function recheck(args) {
  const { baseUrl } = paperOptions(['--check', ...args]);
  const id = await verifyPaperSession(baseUrl);
  return recheckPaperOrder(
    homedir(),
    id,
    new ReadOnlyTransport({
      ibkrBaseUrl: baseUrl,
      timeoutMs: 15000,
      maxBytes: 2097152,
      minIntervalMs: 250,
    }),
  );
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  recheck(process.argv.slice(2))
    .then((report) => {
      console.log(describeReadback(report));
      if (needsReconciliation(report)) process.exitCode = 2;
    })
    .catch((e) => {
      const messages = {
        LOGIN: '请本人在本机 Gateway 登录原模拟账户，再复查原单。',
        TLS: '本机 HTTPS 证书未通过校验。',
        OPTIONS: '仅接受 --selected-paper --port 端口号。',
        SINGLE_ORIGINAL_REQUIRED: '未找到唯一一笔带券商编号的本机委托，请到收件箱选择原单。',
        IBKR_PAPER_SESSION_REQUIRED: '未确认唯一且已选中的原 PAPER 账户，已停止。',
        PRIVATE_HISTORY: '无法核实本机原单，未改动历史。',
        ENOENT: '未找到此模拟账户的本地订单工作台记录。',
      };
      console.error(
        Object.hasOwn(messages, e?.code)
          ? messages[e.code]
          : '只读核对未完成，请检查本机网关和原模拟账户，切勿重发。',
      );
      process.exitCode = 1;
    });
}
