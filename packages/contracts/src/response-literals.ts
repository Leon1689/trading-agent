/** Only short machine literals from the current request. Bound count and character set, never replay surrounding user prose. */
export function quoteLiterals(message: string): string[] {
  const values = new Set<string>();
  for (const [token] of message.matchAll(
    /(?<![A-Za-z0-9_])(?:[A-Z][a-zA-Z]{1,15}\/[A-Za-z_+-]{1,32}(?:\/[A-Za-z_+-]{1,24})?|[A-Z][A-Z0-9]{1,10}(?:[.-][A-Z0-9]{1,6})?|[+-]?\d{1,15}(?:\.\d{1,12})?%?)(?![A-Za-z0-9_])/g,
  )) {
    values.add(token);
    if (values.size === 32) break;
  }
  return [...values];
}

const restatement =
  /简短说明|簡短說明|复述|複述|重述|转述|轉述|逐字保留|原[样樣]保留|\b(?:restate|restating|rephrase|verbatim)\b/iu;
const noLive =
  /(?:禁止|不得|禁用|不允[许許]|不可|严禁|嚴禁)(?:任何|使用|进行|進行)?LIVE|(?:prohibit(?:ed)?|(?:do)?notallow(?:ed)?|forbid(?:den)?|no|never(?:use)?)LIVE|LIVE(?:trading|orders?)?(?:is|are)?(?:prohibited|forbidden|notallowed|disabled|banned|off|禁止|禁用)/i;
const onlyPaper =
  /(?:[仅僅](?:限|允[许許]|可)?|只(?:能|限)?|only(?:for)?)PAPER|PAPER(?:trading|orders?)?only/i;
const human =
  /(?:本人|个人|個人|人工|逐[笔筆]|由我|亲自|親自).{0,10}(?:确[认認]|確認|核准|批准)|(?:personal|individual|human|manual(?:ly)?).{0,24}(?:confirm|approv)|(?:confirm|approv).{0,26}(?:person|individual|manual|human|byme|oneself)/i;
const withRating = /[A-Z][A-Z0-9.-]{0,15}[”"'’ ]{0,4}(?:评级|評級|rating\b)/;

const normalize = (value: string): string => value.replace(/[\s“”"'‘’「」*`]+/g, '');
/** Signals for a requested restatement only. A matching string cannot verify the model's interpretation. */
export function inspectRestatement(
  question: string,
  answer: string,
): { missing: string[]; approval: boolean; paper: boolean; live: boolean; rating: boolean } | null {
  if (!restatement.test(question)) return null;
  const request = normalize(question);
  const response = normalize(answer);
  const original = quoteLiterals(question);
  const actual = new Set(quoteLiterals(answer));
  const missing = original.filter((token) => !actual.has(token));
  const approval =
    human.test(request) &&
    (!human.test(response) ||
      /(?:无需|無需|不用|不必|免除)(?:本人|人工|逐[笔筆])?(?:确[认認]|確認)|(?:no|not|without|doesnotrequire)(?:human|personal|individual|manual)?(?:confirmation|approval)/i.test(
        response,
      ));
  const paper = onlyPaper.test(request) && !onlyPaper.test(response);
  const live =
    noLive.test(request) &&
    (!noLive.test(response) ||
      /LIVE(?:trading)?(?:is)?(?:allowed|enabled|permitted|notprohibited)|(?<!不|非)(?:允[许許]|可以|启用|啟用)LIVE/i.test(
        response,
      ));
  const rating = withRating.test(answer) && !/(?:评级|評級|rating)/iu.test(question);
  return missing.length || approval || paper || live || rating
    ? { missing, approval, paper, live, rating }
    : null;
}
