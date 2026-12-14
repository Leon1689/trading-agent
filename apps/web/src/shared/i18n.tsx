import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import type { Language } from '../../../../packages/contracts/src/language.ts';
import { messages } from './messages.ts';
import type { MessageKey } from './messages.ts';

const LanguageContext = createContext<Language>('zh');
const TimeZoneContext = createContext('UTC');
export function useDisplayTimeZone(): string {
  return useContext(TimeZoneContext);
}
export type MessageValues = Readonly<Record<string, string | number>>;
export type Translate = (key: MessageKey, values?: MessageValues) => string;

export function translator(language: Language): Translate {
  return (key, values = {}) => {
    const text = language === 'zh' ? key : messages[key][language];
    return text.replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g, (placeholder, name: string) =>
      Object.hasOwn(values, name) ? String(values[name]) : placeholder,
    );
  };
}

export function useI18n(): Translate {
  return translator(useContext(LanguageContext));
}

export function useLanguageLocale(): 'zh-CN' | 'zh-TW' | 'en' {
  const language = useContext(LanguageContext);
  return language === 'zh' ? 'zh-CN' : language;
}

export function LanguageProvider({
  language,
  timeZone = 'UTC',
  children,
}: {
  language: Language;
  timeZone?: string;
  children: ReactNode;
}): ReactNode {
  return (
    <LanguageContext.Provider value={language}>
      <TimeZoneContext.Provider value={timeZone}>{children}</TimeZoneContext.Provider>
    </LanguageContext.Provider>
  );
}
