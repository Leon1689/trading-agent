import {
  PredictionMarketKeySchema,
  PredictionSettlementSchema,
  predictionDataUrl,
} from '../../contracts/src/prediction-rules.ts';
import { PredictionReplySchema, usesStationDay } from '../../contracts/src/prediction-rules.ts';
import type { PredictionReply } from '../../contracts/src/prediction-rules.ts';
import { TaskResultSchema } from '../../contracts/src/trading-tasks.ts';
import { isDocument } from './tasks/common.ts';

export type PredictionChoice = { platform: 'kalshi' | 'polymarket'; id: string };
/** Narrow match for an explicit single-market request. Never interpolate free text
 * into a tool instruction, infer an ID from a number or derive a grant. */
export function requestedPrediction(value: string | undefined): PredictionChoice | null {
  if (!value || value.length > 4000) return null;
  const text = value.trim();
  if (
    !/(?:不(?:用|读|讀|看|查|获取|獲取|要|需要)(?:读取|讀取|看|查询|查詢)?(?:订单簿|訂單簿|[盘盤]口)|(?:no|without|skip) (?:the )?(?:order ?book|depth)|detailsOnly\s*=\s*true)/i.test(
      text,
    )
  )
    return null;
  if (
    /(?:不要|禁止|不得|别|別|勿|不准|不要再|不需要)\s*(?:使用|调用|調用|呼叫|联网|連網|查询|查詢|检索|搜尋|读数据|讀資料)|(?:no tools?|do not (?:use|call|search|fetch)|offline only)/i.test(
      text,
    )
  )
    return null;
  const match = text.match(
    /^(?:(?:请|請)?(?:只|仅|僅)(?:研究|查看|查询|查詢|核对|核對|查)|(?:please )?(?:research|check|look up) only)\s*(?:the )?(Kalshi|Polymarket)\s*(?:市场|市場|合约|合約|market|contract)\s*(?:ID(?=[\s:：#])\s*)?[：:#]?\s*([A-Z0-9_.-]{1,200})(?=[。；;，,\s]|$)/i,
  );
  if (!match || !match[1] || !match[2]) return null;
  if ((text.match(/kalshi|polymarket/gi)?.length ?? 0) !== 1) return null;
  const id = match[2].replace(/\.$/, '');
  if (/^(?:ID|TICKER|MARKET|CODE)$/.test(id)) return null;
  const key = PredictionMarketKeySchema.safeParse({ platform: match[1].toLowerCase(), id });
  return key.success ? key.data : null;
}

/** Short verbatim evidence, kept as untrusted text in tool data. Only whole
 * sentences are selected. They do not replace the unabridged rule. */
export function ruleExcerpts(question: string, value: unknown): string[] {
  const result = PredictionSettlementSchema.safeParse(value);
  if (!result.success) return [];
  const s = result.data;
  const source =
    s.platform === 'kalshi'
      ? [s.primary, s.supplement].filter(Boolean).join('\n')
      : (s.description ?? '');
  const statements = source
    .split(/\r?\n|(?<=[.?!。！？])\s+/)
    .map((v) => v.trim())
    .filter((t) => t.length > 0 && t.length <= 1000 && !/^https?:/i.test(t));
  const labels = [...new Set(question.match(/\b[A-Z]{3,16}\b/g) ?? [])].slice(0, 12);
  const cited = statements.filter((t) => labels.some((label) => t.includes(label)));
  const exception = statements.filter((t) =>
    /\b(?:except|unless|non-preliminary|revision|revised|correction|does not count|no data)\b|不计入|除非|修订|未提供/i.test(
      t,
    ),
  );
  const window =
    s.platform === 'polymarket' && usesStationDay(source)
      ? statements.filter(
          (t) =>
            usesStationDay(t) ||
            /will resolve at the issuance.*day following the observation date/i.test(t),
        )
      : [];
  return Array.from(
    new Set([...statements.slice(0, 1), ...cited.slice(0, 1), ...window, ...cited, ...exception]),
  ).slice(0, 4);
}

/** Check only responses since the latest real user message. An assistant reply
 * and a matching historical result do not prove this lookup. */
export function predictionEvidence(
  question: string,
  messages: readonly unknown[],
): 'UNAVAILABLE' | PredictionReply | undefined {
  const key = requestedPrediction(question);
  if (!key) return undefined;
  const prior = messages.findLastIndex(
    (message) =>
      !!message && typeof message === 'object' && 'role' in message && message.role === 'user',
  );
  if (prior < 0) return 'UNAVAILABLE';
  for (const m of messages.slice(prior + 1)) {
    if (
      !m ||
      typeof m !== 'object' ||
      !('role' in m) ||
      m.role !== 'toolResult' ||
      !('toolName' in m) ||
      m.toolName !== 'research_prediction' ||
      !('details' in m) ||
      ('isError' in m && m.isError)
    )
      continue;
    const parsed = TaskResultSchema.safeParse(m.details);
    if (
      !parsed.success ||
      parsed.data.task !== 'research_prediction' ||
      !parsed.data.data ||
      parsed.data.status === 'BLOCKED'
    )
      continue;
    for (const event of parsed.data.data.events) {
      const detail = event.detail;
      if (
        event.id !== key.id ||
        event.platform !== key.platform ||
        !isDocument(detail) ||
        detail.source !== key.platform ||
        detail.mode !== 'live' ||
        !Array.isArray(detail.data) ||
        detail.data.length !== 1
      )
        continue;
      const row = detail.data[0];
      if (
        !isDocument(row) ||
        row.id !== key.id ||
        row.platform !== key.platform ||
        row.url !== predictionDataUrl(key)
      )
        continue;
      const s = PredictionSettlementSchema.safeParse(row.settlement);
      if (
        s.success &&
        s.data.platform === key.platform &&
        s.data.id === key.id &&
        (s.data.platform === 'kalshi'
          ? s.data.primary && s.data.eventId === row.eventId
          : s.data.description)
      ) {
        const prices =
          Array.isArray(row.outcomes) && row.outcomes.length <= 12
            ? row.outcomes.filter(isDocument).map((o) => ({ label: o.label, price: o.price }))
            : [];
        const receipt = PredictionReplySchema.safeParse({
          state: 'FOUND',
          ...(s.data.platform === 'polymarket' ? { platformEndDate: s.data.endsAt } : {}),
          excerpts: ruleExcerpts(question, s.data),
          groupLabel: s.data.platform === 'polymarket' ? (s.data.groupLabel ?? null) : null,
          market: key,
          quoteAsOf: row.asOf ?? null,
          receivedAt: detail.receivedAt ?? null,
          boundary: s.data.platform === 'kalshi' ? (s.data.boundary ?? null) : null,
          sourceHasResult: s.data.platform === 'kalshi' ? !!s.data.result : false,
          prices,
        });
        if (receipt.success) return receipt.data;
      }
    }
  }
  return 'UNAVAILABLE';
}
