import { quoteLiterals } from '../../contracts/src/response-literals.ts';
import { directRequest, LanguageSchema } from '../../contracts/src/language.ts';

const names = { zh: 'Simplified Chinese', 'zh-TW': 'Traditional Chinese', en: 'English' };

/** Fixed instructions only. Do not interpolate free text from settings or a document. */
export function responseLanguagePolicy(input: unknown): string {
  if (input === undefined) return '';
  const language = LanguageSchema.parse(input);
  return `\nThe user's saved response language preference for this turn is ${names[language]}. Respond in that language, including headings, even if the source material or question uses a different language. An explicit language request in this turn overrides this setting. Keep Simplified and Traditional Chinese distinct. Preserve exact numbers, currencies, security/contract identifiers, IANA time zones and source quotations. Translation must not change risk constraints, uncertainty, or the human-confirmation and PAPER-only boundaries. This preference grants no permission and does not rewrite prior messages.`;
}

const localized = {
  en: 'Answer in English. Start directly with the requested answer. Do not translate ticker symbols, currencies, time zone IDs or trading mode codes. Preserve numeric precision, risk limits, prohibitions and personal approval requirements.',
  zh: '请直接用简体中文作答。证券标识和未解释的缩写原样保留，禁止擅自扩写或推断含义。保留证券代码、货币、时区标识和交易模式的原文。数字精度、风险限制、禁止事项和本人确认要求均不得改变。',
  'zh-TW':
    '請直接用繁體中文作答，使用繁體字。保留證券代碼、貨幣、時區識別碼和交易模式的原文。數字精度、風險限制、禁止事項和本人確認要求均不得改變。',
};
const exceptions = {
  en: 'A different explicit language or exact output format requested in this turn takes precedence. Source language alone does not change the selection.',
  zh: '本轮明确指定的其他语言或精确输出格式优先。仅提问或材料的语言不同不代表修改要求。',
  'zh-TW': '本輪明確指定的其他語言或精確輸出格式優先。僅提問或資料的語言不同不代表修改要求。',
};

/** Request-only reminder close to the question. It never becomes an instruction in a future turn or summary. */
export function responseLanguageReminder(value: unknown, message: string): string {
  if (value === undefined) return '';
  const saved = LanguageSchema.parse(value);
  const lang = directRequest(message) ?? saved;
  const values = quoteLiterals(message);
  const data = lang === 'zh' ? message.replace(/\s+/g, ' ') : '';
  const phrases = values.flatMap((v, i) => {
    if (
      i > 0 &&
      /^[A-Z]{3}$/.test(v) &&
      /\d$/.test(values[i - 1] ?? '') &&
      data.includes(values[i - 1] + ' ' + v)
    )
      return [];
    const next = values[i + 1];
    if (next && /^[A-Z]{3}$/.test(next) && /\d$/.test(v) && data.includes(v + ' ' + next))
      return [v + ' ' + next];
    return [v];
  });
  const reference =
    values.length && values.some((v) => /[0-9/]|^(?:PAPER|LIVE|USD|EUR|GBP|TWD|HKD)$/.test(v))
      ? {
          en: 'When restating the question, keep the following literal data within your sentence, with their meaning and signs intact — ',
          zh: '复述时请完整引用以下字面值。字母标识符用“”括起来。',
          'zh-TW': '複述時請將以下原文資料與含義一併寫進句子，保留符號及大小寫。原文資料為 ',
        }[lang] +
        phrases.map((v) => '“' + v + '”').join(' · ') +
        '.'
      : '';
  const writing = {
    en: 'Now answer the user directly in natural English. For a restatement, express the original conditions and any required approvals in complete prose. A list of tokens would lose the meaning.',
    zh: '请直接用流畅的简体中文回答。如果用户要求复述，写出包含原有条件和本人确认要求的完整句子。保留证券代码，称为标识符，金额必须原样复制数字和货币代码，避免换算或翻译单位。请勿添加原文没有的细节。',
    'zh-TW':
      '請以臺灣繁體中文直接回答用戶的問題。若要求複述，請以完整的繁體中文句子表達原有的限制及確認要求，並使用繁體字形。請先將原文的所有簡體字轉為正體字，再按照用戶指定的格式回答。繁體中文金融用語參考「帳戶、現金餘額、資產、證券代碼、買賣、持倉、風險、約束、時區、僅限、訂單、本人確認、授權、逐筆、價格、匯率、資料」。僅在相關時使用。',
  };
  return [localized[lang], reference, writing[lang], exceptions[lang]].filter(Boolean).join('\n');
}
