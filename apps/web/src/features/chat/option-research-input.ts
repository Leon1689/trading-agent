import { OptionResearchQuerySchema } from '../../../../../packages/contracts/src/option-metrics.ts';
import type { OptionResearchQuery } from '../../../../../packages/contracts/src/option-metrics.ts';
import { OptionCandidateRulesSchema } from '../../../../../packages/contracts/src/option-candidate-screen.ts';
import type { OptionCandidateRules } from '../../../../../packages/contracts/src/option-candidate-screen.ts';
import { UiInputError } from '../../shared/input-error.ts';

function integer(value: FormDataEntryValue | null): number | undefined {
  if (typeof value !== 'string' || !/^[0-9]{1,5}$/.test(value.trim())) return undefined;
  return Number(value.trim());
}

/** Local form feedback is typed; source decimal strings and large OI values remain untouched. */
export function optionResearchInput(
  form: FormData,
  screening: boolean,
): { input: OptionResearchQuery; rules?: OptionCandidateRules } {
  const query = OptionResearchQuerySchema.safeParse({
    symbol: String(form.get('symbol') ?? '')
      .trim()
      .toUpperCase(),
    from: form.get('from'),
    to: form.get('to'),
    right: form.get('right'),
    limit: integer(form.get('limit')),
  });
  if (!query.success)
    throw new UiInputError('请核对标的、先后有序的到期日期、CALL/PUT方向和1–100的整数来源页上限。');
  if (!screening) return { input: query.data };
  const rules = OptionCandidateRulesSchema.safeParse({
    maxPages: integer(form.get('maxPages')),
    maxResults: integer(form.get('maxResults')),
    maxQuoteAgeSeconds: integer(form.get('maxQuoteAgeSeconds')),
    maxRelativeSpread: form.get('maxRelativeSpread'),
    minOpenInterest: form.get('minOpenInterest'),
    openInterestOnOrAfter: form.get('openInterestOnOrAfter'),
    ...(form.has('requireReportedEquity') ? { requireReportedEquity: true } : {}),
  });
  if (!rules.success)
    throw new UiInputError(
      '请核对筛选条件：页数1–5、候选1–100、报价时差1–86400整数秒、相对价差0–2（最多6位小数）、非负且最多24位整数OI及有效数据日期。',
    );
  return { input: query.data, rules: rules.data };
}
