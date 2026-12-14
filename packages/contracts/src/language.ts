import { z } from 'zod';

/** Locale identifiers are metadata, never user-authored model instructions. */
export const LanguageSchema = z.enum(['zh', 'zh-TW', 'en']);
export type Language = z.infer<typeof LanguageSchema>;

/** Only recognize a direct request at the start. Other instructions remain available in the original question. */
export function directRequest(message: string): Language | undefined {
  const lang = message
    .trimStart()
    .match(
      /^(?:(?:仅|僅)?(?:这次|這次|本轮|本輪|本次)[，, ]?)?(?:请|請)?(?:使用|改用|用|以|(?:please )?(?:(?:reply|answer|respond) in|use))\s*(english\b|traditional chinese\b|simplified chinese\b|英[语語文]|简体(?:中文)?|簡體(?:中文)?|繁体(?:中文)?|繁體(?:中文)?)/i,
    )?.[1]
    ?.toLowerCase();
  if (!lang) return undefined;
  if (lang === 'english' || lang.startsWith('英')) return 'en';
  return lang.startsWith('繁') || lang === 'traditional chinese' ? 'zh-TW' : 'zh';
}
