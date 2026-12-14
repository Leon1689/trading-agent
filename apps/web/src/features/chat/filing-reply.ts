import { FilingReferenceSchema } from '../../../../../packages/contracts/src/filing-reference.ts';
import type { FilingReference } from '../../../../../packages/contracts/src/filing-reference.ts';
import {
  filingRatios,
  filingCalculations,
  filingMetrics,
} from '../../../../../packages/contracts/src/filings.ts';
import { messages } from '../../shared/messages.ts';

const title = '财报比较追问';
const headings = new Set<string>([title, ...Object.values(messages[title])]);
type Ratio = (typeof filingRatios)[number];
interface Conflict {
  symbol: string;
  id: Ratio;
  stated: string;
  attached: string | null;
  other: string[];
  formula?: true;
}
interface Check {
  previous: boolean;
  reference: FilingReference;
  conflicts: Conflict[];
  matched: number;
}
export function readFilingReference(text: string): FilingReference | null {
  if (text.length > 20000) return null;
  const [heading, , json, separator] = text.split('\n', 4);
  if (!heading || !headings.has(heading) || !json || separator !== '') return null;
  try {
    const v = FilingReferenceSchema.safeParse(JSON.parse(json));
    return v.success ? v.data : null;
  } catch {
    return null;
  }
}
const claims = new RegExp(
  '\\b(' +
    filingRatios.join('|') +
    ')\\b[）)\\s]*(?:为|為|is|was|[=：:])\\s*["“]?(-?\\d{1,68}\\.\\d{6})(?![0-9A-Za-z]|\\s*[%％])',
  'g',
);
// Resolve a single explicit reference to the adjacent turn. Never search other
// chats, fall back from malformed attachments or assume a global active issuer.
const followUp =
  /^(?:(?:请|請)?(?:仅|僅|只)?(?:依据|依據|根據|根据|參考|参考|使用|核对|核對)(?:本会话|本會話)?(?:上一轮|上一輪|上次)(?:的)?(?:财报|財報)?附件|(?:please )?(?:use|check|refer to|based on) (?:only )?(?:the )?previous (?:turn['’]s )?(?:filing )?attachment\b)/i;
const operands = new Set<string>([...filingMetrics.map((v) => v.id), 'valuation.marketCap']);
const equation = new RegExp(
  '\\b(' +
    filingRatios.join('|') +
    ')\\b[）)\\s]*(?:=|:|：|为|為|is)\\s*' +
    '(?:-?\\d{1,68}\\.\\d{6}\\s*[,，]\\s*(?:来源于|來源於|计算式为|計算式為|from|using)\\s*)?' +
    '([A-Za-z.]{1,38})\\s*[/÷]\\s*([A-Za-z.]{1,38})[。.]?$',
);
/** Only check explicit, unambiguous quotes. This is not a language verdict. */
export function inspectFilingReply(
  question: string,
  answer: string,
  previousQuestion?: string,
): Check | null {
  const previous = !!previousQuestion && followUp.test(question.trimStart());
  const reference = readFilingReference(previous && previousQuestion ? previousQuestion : question);
  if (!reference) return null;
  const rows = reference.facts.filter((v) => v.status === 'SELECTED');
  const conflicts: Conflict[] = [];
  let matched = 0;
  let section: string | undefined;
  const symbols = new Set(reference.facts.map((v) => v.symbol));
  for (const raw of answer.slice(0, 40000).split('\n')) {
    const line = raw.replace(/[*`]/g, '').trim();
    const words = line.match(/(?<![A-Za-z0-9._-])[A-Z0-9][A-Z0-9.-]*(?![A-Za-z0-9._-])/g) ?? [];
    const names = [...new Set(words.filter((w) => symbols.has(w)))];
    // Some models use a standalone bold issuer with a trailing colon. A new
    // unknown heading must also clear the previous issuer before parsing values.
    if (/^#{1,6}\s/.test(line) || /[:：]$/.test(line) || /^\*\*[^*]+\*\*$/.test(raw.trim())) {
      const heading = line
        .replace(/^#{1,6}\s+/, '')
        .replace(/[:：]$/, '')
        .trim();
      section = symbols.has(heading) ? heading : undefined;
    }
    if (names.length > 1) {
      section = undefined;
      continue;
    }
    const owner = names[0] ?? section;
    if (names.length && names[0] !== section) section = undefined;
    const item = rows.find((r) => r.symbol === owner);
    if (!item) continue;
    const formula = line.length <= 512 ? equation.exec(line.replace(/[。.]\s*$/, '')) : null;
    if (
      formula &&
      !/(?:\b(?:no|not|never|wrong|incorrect|avoid|ignore|instead)\b|错误|錯誤|不要|并非|並非|不是|并不|不可|勿)/i.test(
        line,
      )
    ) {
      const [, metric, n, d] = formula;
      const measure = item.ratios.find((v) => v[0] === metric);
      if (measure && n && d && operands.has(n) && operands.has(d)) {
        const id = measure[0];
        const attached = filingCalculations[id];
        const stated = n + ' / ' + d;
        if (
          attached !== stated &&
          !conflicts.some((v) => v.symbol === owner && v.id === id && v.stated === stated)
        ) {
          conflicts.push({ symbol: item.symbol, id, stated, attached, other: [], formula: true });
          if (conflicts.length === 24) break;
        }
      }
    }
    for (const match of line.matchAll(claims)) {
      const [, identifier, stated] = match;
      const measure = item.ratios.find((q) => q[0] === identifier);
      if (!measure || !stated) continue;
      const [id, attached] = measure;
      if (attached === stated) {
        matched++;
        continue;
      }
      const other = rows
        .filter((r) => r.symbol !== owner && r.ratios.some((q) => q[0] === id && q[1] === stated))
        .map((v) => v.symbol);
      if (!conflicts.some((v) => v.symbol === owner && v.id === id && v.stated === stated)) {
        conflicts.push({ symbol: item.symbol, id, stated, attached, other });
      }
      if (conflicts.length === 24) return { previous, reference, conflicts, matched };
    }
  }
  if (previous && !matched && !conflicts.length) return null;
  return { previous, reference, conflicts, matched };
}
