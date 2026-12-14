import { EarningsCalendarQuerySchema } from '../../../../../packages/contracts/src/earnings-calendar.ts';
import type {
  EarningsCalendarReport,
  EarningsCalendarQuery,
} from '../../../../../packages/contracts/src/earnings-calendar.ts';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import { UiInputError } from '../../shared/input-error.ts';
export type EarningsItem = EarningsCalendarReport['items'][number];
export interface CalendarReading {
  calendar: EarningsCalendarQuery;
  fileId?: string;
}
export function calendarBody(
  input: CalendarReading,
  question = '核对财报日期、来源和变更，保留来源范围限制。',
): Record<string, unknown> {
  return {
    input: {
      question,
      calendar: input.calendar,
      ...(input.fileId ? { fileIds: [input.fileId], calendarFile: true } : {}),
    },
    allowedScopes: input.fileId ? ['market', 'files'] : ['market'],
  };
}
export function calendarResponse(
  result: TaskResult,
  input: CalendarReading,
): EarningsCalendarReport {
  const view = result.task === 'research_market' ? result.data?.calendarView : undefined;
  if (
    !view ||
    result.effects.length ||
    result.submitted ||
    !['PARTIAL', 'COMPLETE'].includes(result.status) ||
    JSON.stringify(view.requested) !==
      JSON.stringify(EarningsCalendarQuerySchema.parse(input.calendar)) ||
    input.fileId !== view.declaration?.fileId
  )
    throw new UiInputError(
      input.fileId
        ? '日历文件无法核对，请检查格式、日期范围、代码和记录数。'
        : '返回任务与财报日历不一致。',
    );
  return view;
}
export type CalendarChange = {
  kind: 'ADDED' | 'NOT_SEEN' | 'CHANGED' | 'AMBIGUOUS';
  before: EarningsItem[];
  after: EarningsItem[];
};
export type CalendarDiff = {
  state: 'COMPARABLE' | 'UNAVAILABLE' | 'REGRESSION' | 'DIFFERENT';
  changes: CalendarChange[];
  priorTime: string | null;
};
function group(items: EarningsItem[]): Map<string, EarningsItem[]> {
  const out = new Map<string, EarningsItem[]>();
  for (const r of items) {
    const key = JSON.stringify([
      r.symbol,
      r.timing?.eventId ? 'event' : 'date',
      r.timing?.eventId ?? r.date,
    ]);
    const old = out.get(key) ?? [];
    old.push(r);
    out.set(key, old);
  }
  return out;
}
export function compareEarningsObservations(
  previous: EarningsCalendarReport,
  current: EarningsCalendarReport,
): CalendarDiff {
  const state = (state: CalendarDiff['state'], changes: CalendarChange[] = []): CalendarDiff => ({
    state,
    changes,
    priorTime: previous.receivedAt,
  });
  if (
    previous.status === 'UNAVAILABLE' ||
    current.status === 'UNAVAILABLE' ||
    !current.source ||
    !current.receivedAt ||
    !previous.receivedAt
  )
    return state('UNAVAILABLE');
  if (
    JSON.stringify(previous.requested) !== JSON.stringify(current.requested) ||
    previous.source !== current.source ||
    previous.declaration?.fileId !== current.declaration?.fileId ||
    previous.coverage !== current.coverage
  )
    return state('DIFFERENT');
  if (
    Date.parse(current.receivedAt) < Date.parse(previous.receivedAt) ||
    (previous.sourceAsOf &&
      (!current.sourceAsOf || Date.parse(previous.sourceAsOf) > Date.parse(current.sourceAsOf)))
  )
    return state('REGRESSION');
  const a = group(previous.items);
  const b = group(current.items);
  const changes: CalendarChange[] = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const before = a.get(key) ?? [];
    const after = b.get(key) ?? [];
    const left = before[0];
    const right = after[0];
    if (before.length > 1 || after.length > 1) {
      changes.push({ kind: 'AMBIGUOUS', before, after });
      continue;
    }
    if (left && right) {
      const facts = (row: EarningsItem): string => JSON.stringify({ ...row, sourceIndex: null });
      if (facts(left) === facts(right)) continue;
      const old = left.lastUpdated;
      const fresh = right.lastUpdated;
      const regressed =
        old &&
        fresh &&
        (old.length === 10) === (fresh.length === 10) &&
        Date.parse(old) > Date.parse(fresh);
      changes.push({ kind: regressed ? 'AMBIGUOUS' : 'CHANGED', before, after });
    } else changes.push({ kind: left ? 'NOT_SEEN' : 'ADDED', before, after });
  }
  return state('COMPARABLE', changes);
}
