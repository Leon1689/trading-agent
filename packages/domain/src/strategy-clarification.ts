/** Only recognize complete, labelled clauses. An incomplete or conditional
 * statement stays visible for editing and cannot silently supply a number. */
export type ParameterOrigin = {
  source: 'USER_INPUT' | 'USER_TEXT' | 'MODEL' | 'PROPOSED' | 'DEFAULT' | 'DERIVED';
  turn?: number;
  quote?: string;
  calculation?:
    'YEARS_TO_MONTHS' | 'PERCENT_TO_RATIO' | 'RISK_LABEL' | 'CURRENCY_LABEL' | 'MANUAL_REVIEW_ZONE';
};
type BriefIssue = {
  turn: number;
  text: string;
  code: 'DUPLICATE' | 'UNRECOGNIZED' | 'INVALID' | 'TOO_LONG';
};
export type BriefFields = Record<string, string | number | Record<string, number>>;
export type StrategyBrief = {
  fields: BriefFields;
  origins: Record<string, ParameterOrigin>;
  issues: BriefIssue[];
  defaults: { timezone?: 'UTC' };
};
type SetField = (
  key: string,
  value: BriefFields[string],
  calculation?: ParameterOrigin['calculation'],
) => void;
function percentage(text: string): number | null {
  const plain = text.match(/^(\d{1,3})(?:\.(\d{1,4}))?\s*[%％]$/);
  if (!plain) return null;
  const units = Number(plain[1]) * 10000 + Number((plain[2] ?? '').padEnd(4, '0'));
  return units > 0 && units <= 1_000_000 ? units / 1_000_000 : null;
}
function decimalRatio(text: string): number | null {
  if (!/^(?:0\.\d{1,6}|1\.0{1,6})$/.test(text)) return null;
  const n = Number(text);
  return n > 0 ? n : null;
}
function parseWeights(text: string): Record<string, number> | null {
  const parts = text.trim().split(/\s*(?:[+、/]|(?:和|與|与)|\band\b)\s*/i);
  if (parts.length > 30) return null;
  // Never infer the unit of an unlabeled entry from its neighbors.
  const ratio = /[%％]/.test(text) ? percentage : decimalRatio;
  const values: Record<string, number> = {};
  for (const part of parts) {
    const row = part.match(
      /^([A-Z0-9][A-Z0-9.-]{0,23})\s*(?:[=:：]|\s)\s*(\d+(?:\.\d+)?(?:\s*[%％])?)$/,
    );
    if (!row || !row[1] || !row[2] || Object.hasOwn(values, row[1])) return null;
    const fraction = ratio(row[2]);
    if (fraction === null) return null;
    values[row[1]] = fraction;
  }
  return values;
}
function parseClause(clause: string, set: SetField): 'INVALID' | 'UNRECOGNIZED' | null {
  const statement = clause
    .replace(
      /^(?:(?:我的|我想把|我希望|我计划|我計劃|请将|請將|请把|請把)|(?:my|i have|i want|set my|please set)\s+)\s*/i,
      '',
    )
    .match(
      /^(策略名称|策略名稱|名称|名稱|名字|目标|目標|投资目标|投資目標|预算(?:金额|上限)?|預算(?:金額|上限)?|币种|幣種|期限|研究期限|投资期限|投資期限|风险(?:偏好|承受能力)?|風險(?:偏好|承受能力)?|单一仓位上限|單一倉位上限|单仓上限|單倉上限|仓位上限|倉位上限|回撤暂停线|回撤暫停線|配比|配置|权重|權重|时区|時區|检查时间|檢查時間|strategy name\b|name\b|goal\b|objective\b|budget\b|currency\b|(?:time )?horizon\b|duration\b|risk(?: tolerance)?\b|max(?:imum)? (?:position|weight)(?: weight)?\b|pause drawdown\b|weights\b|allocation\b|time ?zone\b|schedule\b)\s*(?:[=:：]|改为|改為|设为|設為|是|为|為|用|为期|為期|is\b|of\b|to\b)?\s*(.*)$/i,
    );
  if (!statement?.[1]) return 'UNRECOGNIZED';
  const label = statement[1].toLowerCase();
  const value = statement[2]?.trim();
  if (!value) return 'INVALID';
  if (/名称|名稱|名字|name/.test(label)) {
    if (value.length > 120) return 'INVALID';
    set('name', value);
  } else if (/目标|目標|goal|objective/.test(label)) {
    set('objective', value);
  } else if (/预算|預算|budget/.test(label)) {
    const amount = value.match(
      /^(?:([A-Z]{3})\s*)?(\d{1,10}(?:\.\d{1,2}0{0,4})?)\s*([A-Z]{3}|美元|美金|港币|港幣|人民币|人民幣)?$/,
    );
    if (!amount?.[2] || (amount[1] && amount[3])) return 'INVALID';
    const cash = Number(amount[2]);
    if (cash <= 0 || cash > 1e9) return 'INVALID';
    set('budget', cash);
    const code = amount[1] ?? amount[3];
    if (code)
      set(
        'currency',
        /美元|美金/.test(code) ? 'USD' : /港/.test(code) ? 'HKD' : /人民/.test(code) ? 'CNY' : code,
        /^[A-Z]{3}$/.test(code) ? undefined : 'CURRENCY_LABEL',
      );
  } else if (/币种|幣種|currency/.test(label)) {
    if (!/^[A-Z]{3}$/.test(value)) return 'INVALID';
    set('currency', value);
  } else if (/期限|duration|horizon/.test(label)) {
    const term = value.match(/^(\d{1,3})\s*(个月|個月|月|年|months?|years?)$/i);
    if (!term?.[2]) return 'INVALID';
    const years = /年|year/i.test(term[2]);
    const months = Number(term[1]) * (years ? 12 : 1);
    if (months < 1 || months > 600) return 'INVALID';
    set('horizonMonths', months, years ? 'YEARS_TO_MONTHS' : undefined);
  } else if (/风险|風險|risk/.test(label)) {
    const risk = /^(保守型?|低|conservative|low)$/i.test(value)
      ? 'CONSERVATIVE'
      : /^(中等|适中型?|適中型?|平衡型?|moderate|medium)$/i.test(value)
        ? 'MODERATE'
        : /^(进取型?|進取型?|激进型?|激進型?|高|aggressive|high)$/i.test(value)
          ? 'AGGRESSIVE'
          : null;
    if (!risk) return 'INVALID';
    set('riskTolerance', risk, 'RISK_LABEL');
  } else if (/上限|回撤|max|drawdown/.test(label)) {
    const drawdown = /回撤|drawdown/.test(label);
    const percent = percentage(value);
    const fraction = percent ?? (drawdown ? null : decimalRatio(value));
    if (fraction === null) return 'INVALID';
    set(
      drawdown ? 'pauseDrawdown' : 'maxPositionWeight',
      fraction,
      percent === null ? undefined : 'PERCENT_TO_RATIO',
    );
  } else if (/配置|配比|权重|權重|weights|allocation/.test(label)) {
    const weights = parseWeights(value);
    if (!weights) return 'INVALID';
    set('weights', weights, /[%％]/.test(value) ? 'PERCENT_TO_RATIO' : undefined);
  } else if (/时区|時區|zone/.test(label)) {
    if (value.length > 100 || !/^(?:UTC|[A-Za-z_]+(?:\/[a-zA-Z_0-9+-]+){1,2})$/.test(value))
      return 'INVALID';
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
    } catch {
      return 'INVALID';
    }
    set('timezone', value);
  } else {
    if (!/^(?:(?:每日|每天|daily)\s*)?(?:[01]\d|2[0-3]):[0-5]\d$/i.test(value)) return 'INVALID';
    set('schedule', value);
  }
  return null;
}
export function extractStrategyBrief(turns: readonly string[]): StrategyBrief {
  const fields: BriefFields = {};
  const origins: Record<string, ParameterOrigin> = {};
  const issues: BriefIssue[] = [];
  let count = 0;
  for (const [index, message] of turns.entries()) {
    const turn = index + 1;
    const seen = new Set<string>();
    const statements = message
      .split(/[。；;\n，,]|[.](?=\s|$)/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (!statements.length)
      issues.push({ turn, text: message.slice(0, 500), code: 'UNRECOGNIZED' });
    for (const quote of statements) {
      if (++count > 80 || issues.length >= 79) {
        issues.push({ turn, text: quote.slice(0, 500), code: 'TOO_LONG' });
        return { fields, origins, issues: issues.slice(0, 80), defaults: {} };
      }
      if (quote.length > 500) {
        issues.push({ turn, text: quote.slice(0, 500), code: 'TOO_LONG' });
        continue;
      }
      const problem = parseClause(quote, (key, value, calculation) => {
        if (seen.has(key)) {
          if (JSON.stringify(fields[key]) !== JSON.stringify(value))
            issues.push({ turn, text: quote, code: 'DUPLICATE' });
          return;
        }
        seen.add(key);
        fields[key] = value;
        origins[key] = {
          turn,
          quote,
          source: calculation ? 'DERIVED' : 'USER_TEXT',
          ...(calculation ? { calculation } : {}),
        };
      });
      if (problem) issues.push({ turn, text: quote, code: problem });
    }
  }
  const defaults: StrategyBrief['defaults'] = {};
  // No guessed trading schedule. UTC is proposed only for displaying an undated study.
  if (!fields.timezone && !fields.schedule) {
    defaults.timezone = 'UTC';
    origins.timezone = { source: 'DEFAULT', calculation: 'MANUAL_REVIEW_ZONE' };
  }
  return { fields, origins, issues, defaults };
}
