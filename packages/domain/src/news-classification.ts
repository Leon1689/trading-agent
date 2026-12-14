import { assertTrading as requireThat, TradingError } from './trading-error.ts';
export interface NewsArticle {
  id?: string;
  title: string;
  text?: string;
  url?: string | null;
  source: string;
  publishedAt?: string | null;
  symbols: string[];
  sector?: string;
}
export interface NewsInput {
  asOf: string;
  limit: number;
  articles: NewsArticle[];
}
interface NewsPayload {
  title: string;
  text: string;
  url: string | null;
  source: string;
  publishedAt: string | null;
  symbols: string[];
  sector: string | null;
}
interface ClassifiedArticle extends NewsPayload {
  id: string;
  category: string;
  classification: { method: 'LOCAL_HEURISTIC'; ruleId: string; confirmed: false };
  ageMs: number | null;
}
export type NewsDigest = (value: unknown) => string;
const METHOD_VERSION = 'research-1.0.0';
const classificationRules = [
  {
    category: 'MACRO',
    id: 'macro-keywords',
    pattern:
      /\b(?:inflation|cpi|gdp|fomc|federal reserve|central bank|interest rates?|unemployment|treasury yields?|tariffs?)\b|通胀|美联储|央行|国内生产总值|关税|失业率|降息|加息/i,
  },
  {
    category: 'INDUSTRY',
    id: 'industry-keywords',
    pattern:
      /\b(?:semiconductors?|banking|pharmaceuticals?|automakers?|oil industry|renewable energy|real estate|retail sector)\b|半导体|银行业|医药行业|汽车行业|房地产|新能源|零售业/i,
  },
];
export function classifyNewsDomain(input: NewsInput, digest: NewsDigest): NewsClassificationReport {
  const asOf = Date.parse(input.asOf);
  const limit = input.limit;
  const seen = new Map<string, { original: NewsPayload; item: ClassifiedArticle }>();
  let duplicates = 0;
  for (const article of input.articles) {
    const publishedAt = article.publishedAt == null ? null : Date.parse(article.publishedAt);
    requireThat(
      publishedAt === null || publishedAt <= asOf,
      'FUTURE_DATA',
      '新闻时间晚于分析截至时间。',
    );
    let url: string | null = null;
    if (article.url != null) {
      let parsed: URL;
      try {
        parsed = new URL(article.url);
      } catch {
        throw new TradingError('INVALID_URL', '来源链接不是有效URL。');
      }
      requireThat(
        ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password,
        'INVALID_URL',
        '来源链接只支持不含凭据的HTTP(S)。',
      );
      url = parsed.href;
    }
    const symbols = article.symbols;
    const key = article.id
      ? `${article.source}:${article.id}`
      : (url ?? digest([article.source, article.title, article.publishedAt ?? null]));
    const payload = {
      title: article.title,
      text: article.text ?? '',
      url,
      source: article.source,
      publishedAt: article.publishedAt ?? null,
      symbols: [...new Set(symbols)].sort(),
      sector: article.sector ?? null,
    };
    if (seen.has(key)) {
      requireThat(
        digest(seen.get(key)?.original) === digest(payload),
        'EVENT_CONFLICT',
        '相同新闻ID存在不同内容。',
      );
      duplicates++;
      continue;
    }
    const matched = classificationRules.find((rule) =>
      rule.pattern.test(`${article.title}\n${article.text ?? ''}`),
    );
    const category =
      matched?.category ??
      (article.sector ? 'INDUSTRY' : symbols.length ? 'COMPANY' : 'UNCLASSIFIED');
    const reason =
      matched?.id ??
      (article.sector
        ? 'provided-sector'
        : symbols.length
          ? 'provided-symbols'
          : 'no-rule-matched');
    seen.set(key, {
      original: payload,
      item: {
        id: key,
        ...payload,
        category,
        classification: { method: 'LOCAL_HEURISTIC', ruleId: reason, confirmed: false },
        ageMs: publishedAt === null ? null : asOf - publishedAt,
      },
    });
  }
  const items = [...seen.values()]
    .map((x) => x.item)
    .sort((a, b) => (a.ageMs ?? Infinity) - (b.ageMs ?? Infinity) || a.id.localeCompare(b.id));
  return {
    asOf: input.asOf,
    items: items.slice(0, limit),
    availableItems: items.length,
    duplicatesRemoved: duplicates,
    truncated: items.length > limit,
    ordering: 'KNOWN_PUBLICATION_TIME_NEWEST_FIRST',
    classificationVersion: METHOD_VERSION,
    rankingClaim: 'NOT_BOBBY_HOT_TRADES_RANKING',
    inputAuthority: 'USER_SUPPLIED_SCENARIO',
  };
}

/** Exact calculation result; unknown values retain their nullable representation. */
export type NewsClassificationReport = {
  asOf: string;
  items: ClassifiedArticle[];
  availableItems: number;
  duplicatesRemoved: number;
  truncated: boolean;
  ordering: string;
  classificationVersion: string;
  rankingClaim: string;
  inputAuthority: string;
};
