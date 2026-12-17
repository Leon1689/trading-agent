import { TaskResultSchema, type TaskResult } from '../../contracts/src/trading-tasks.ts';
import type { AgentSession } from '@earendil-works/pi-coding-agent';
import { PiRunError } from './runtime-support.ts';
type Messages = AgentSession['messages'];
type Message = Messages[number];

function researchResult(
  item: Message | undefined,
): Extract<TaskResult, { task: 'research_market' }>['data'] {
  if (item?.role !== 'toolResult' || item.toolName !== 'research_market' || item.isError)
    return null;
  const parsed = TaskResultSchema.safeParse(item.details);
  return parsed.success &&
    parsed.data.task === 'research_market' &&
    parsed.data.status !== 'BLOCKED'
    ? parsed.data.data
    : null;
}
/** Fixed instructions, independent of company names, document contents or any other provider text. */
export function researchResultGuide(last: Message | undefined): string {
  if (last?.role !== 'toolResult' || last.toolName !== 'research_market') return '';
  const data = researchResult(last);
  if (!data)
    return 'This research attempt was unavailable. Explain the missing evidence or ask a precise question. Do not keep retrying the same request or infer any figure from a failed call.';
  if (data?.ibkrOptions)
    return 'Use IBKR option observations for the selected scope. State the trading venue and contract month. Call out missing and frozen data, original OI precision and per-contract timestamps. If rules are present, state the side and instrument. Treat reported order types and time-in-force as independent observations. Do not infer native OCO, combinations, approvals or execution. No data is an order or evidence of execution.';
  if (data?.publicEvents)
    return 'Use the current disclosure index without searching it again. Answer the latest user question about the newly received events. Use at most three relevant items from publicEvents, with form, date, item number, and original URL. Describe index entries as leads, not the full text. Do not repeat a financial report from a prior turn.';
  if (data?.filingReport)
    return 'Use this filing without fetching it again. Missing valuation inputs are not required to read an income statement. Answer the latest question from filingReport. Give the period, the relevant numbers with units, and the original filing link. Separate unavailable valuation fields from verified financial statements. Do not reuse an older answer.';
  return '';
}

function textOf(message: Message | undefined): string {
  if (message?.role !== 'assistant') return '';
  return message.content.map((part) => (part.type === 'text' ? part.text : '')).join('');
}

/** A global last-text lookup may step back through an empty length-limited response into a prior turn. */
export function currentTurnAnswer(messages: Messages, language: unknown): string {
  const start = messages.findLastIndex((item) => item.role === 'user');
  const last = messages.at(-1);
  if (
    start < 0 ||
    start >= messages.length - 1 ||
    last?.role !== 'assistant' ||
    last.stopReason === 'error' ||
    last.stopReason === 'aborted'
  )
    throw new PiRunError('PROVIDER_ERROR', 'The model did not finish this turn', 502);
  const text = textOf(last);
  const prior = textOf(messages.slice(0, start).findLast((item) => item.role === 'assistant'));
  const current = messages.slice(start + 1);
  const tool = current.findLast((item) => item.role === 'toolResult');
  const result = researchResult(tool);
  const interrupted = last.stopReason === 'length' || last.stopReason === 'toolUse' || !text.trim();
  if (!interrupted && (!result || prior.trim() !== text.trim())) return text;

  // Use only validated evidence from this turn. No automatic retry or extra charged request.
  const events = result?.publicEvents?.results.find((item) => item.category === 'COMPANY')?.read;
  const entries = (events?.data.rows ?? [])
    .filter((row) => row.category === 'COMPANY')
    .sort((a, b) => Date.parse(b.acceptedAt) - Date.parse(a.acceptedAt))
    .slice(0, 3);
  const opening =
    language === 'en'
      ? 'Model summary unavailable. The verified SEC index returned these disclosures. Full text has not been reviewed.'
      : language === 'zh-TW'
        ? '本輪模型摘要未完成。以下為 SEC 公告索引，尚未讀取正文。'
        : '本轮模型摘要未完成。以下为 SEC 公告索引，尚未读取正文。';
  if (entries.length)
    return [
      opening,
      ...entries.map(
        (row) =>
          '- ' +
          row.symbol +
          ' · ' +
          row.form +
          ' · ' +
          row.acceptedAt.slice(0, 10) +
          ' · ' +
          row.items.join(', ') +
          ' ' +
          row.url,
      ),
    ].join('\n');
  const row = result?.filingReport?.companies[0];
  const packet = row?.packet;
  const filing = packet?.candidates.find((c) => c.accession === packet.selected);
  if (row?.mode === 'SEC_PUBLIC' && packet && filing)
    return [
      language === 'en'
        ? 'Model summary unavailable. See the verified filing and data card.'
        : language === 'zh-TW'
          ? '本輪模型摘要未完成，請核對原始申報與資料卡。'
          : '本轮模型摘要未完成，请核对原始申报与数据卡。',
      row.symbol + ' · ' + filing.form + ' · ' + filing.reportDate + ' ' + filing.url,
    ].join('\n');
  if (!interrupted) return text;
  throw new PiRunError(
    'PROVIDER_ERROR',
    'No complete answer for this question. Inspect the saved tool results.',
    502,
  );
}
