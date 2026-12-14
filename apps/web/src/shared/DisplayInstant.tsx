import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { useDisplayTimeZone, useLanguageLocale } from './i18n.tsx';
import { z } from 'zod';
const instant = z.iso.datetime({ offset: true });
/** Localize application timestamps only. Provider quotes and market calendars keep their own source zones. */
export function DisplayInstant({ value }: { value: string }): ReactNode {
  const zone = useDisplayTimeZone();
  const locale = useLanguageLocale();
  const formatter = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(locale, {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
        timeZoneName: 'longOffset',
      });
    } catch {
      return null;
    }
  }, [zone, locale]);
  const time = Date.parse(value);
  if (!formatter || !instant.safeParse(value).success || !Number.isFinite(time))
    return <span>{value}</span>;
  return (
    <time dateTime={value} title={value}>
      {formatter.format(time)} · {zone}
    </time>
  );
}
