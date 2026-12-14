import test from 'node:test';
import assert from 'node:assert/strict';
import { nextDailyOccurrence, latestDailyOccurrence } from '../../domain/src/daily-schedule.ts';
import { DailyScheduleSchema } from '../../contracts/src/daily-schedule.ts';
const schedule = (timeZone, localTime) => ({ kind: 'DAILY', timeZone, localTime });
const next = (zone, time, after) =>
  new Date(nextDailyOccurrence(schedule(zone, time), Date.parse(after))).toISOString();
const latest = (zone, time, at) =>
  new Date(latestDailyOccurrence(schedule(zone, time), Date.parse(at))).toISOString();
test('daily calendar uses the requested zone and chooses a strictly future minute', () => {
  assert.equal(next('Asia/Shanghai', '09:30', '2026-12-07T01:29:59Z'), '2026-12-07T01:30:00.000Z');
  assert.equal(next('Asia/Shanghai', '09:30', '2026-12-07T01:30:00Z'), '2026-12-08T01:30:00.000Z');
  assert.equal(
    latest('Asia/Shanghai', '09:30', '2026-12-10T01:29:59Z'),
    '2026-12-09T01:30:00.000Z',
  );
  assert.equal(next('Asia/Kathmandu', '00:05', '2026-12-07T18:19:59Z'), '2026-12-07T18:20:00.000Z');
});
test('spring gaps skip a day; folds use only their first occurrence including non-hour DST', () => {
  assert.equal(
    next('America/New_York', '02:30', '2027-03-14T05:00:00Z'),
    '2027-03-15T06:30:00.000Z',
  );
  assert.equal(
    next('America/New_York', '01:30', '2026-11-01T04:00:00Z'),
    '2026-11-01T05:30:00.000Z',
  );
  assert.equal(
    next('America/New_York', '01:30', '2026-11-01T06:00:00Z'),
    '2026-11-02T06:30:00.000Z',
  );
  assert.equal(
    latest('America/New_York', '01:30', '2026-11-01T06:40:00Z'),
    '2026-11-01T05:30:00.000Z',
  );
  assert.equal(
    next('Australia/Lord_Howe', '02:15', '2026-10-03T12:00:00Z'),
    '2026-10-04T15:15:00.000Z',
  );
  assert.equal(next('Pacific/Apia', '09:30', '2011-12-29T20:00:00Z'), '2011-12-30T19:30:00.000Z');
});
test('calendar boundary refuses malformed dates, time zones and extra execution fields', () => {
  for (const value of [
    schedule('No/Such_Zone', '09:00'),
    schedule('UTC', '24:00'),
    schedule('UTC', '9:30'),
    schedule('+08:00', '09:30'),
    { ...schedule('UTC', '09:30'), submit: true },
  ]) {
    assert.equal(DailyScheduleSchema.safeParse(value).success, false);
  }
});
