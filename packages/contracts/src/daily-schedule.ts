import { z } from 'zod';
export const DailyScheduleSchema = z.strictObject({
  kind: z.literal('DAILY'),
  timeZone: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z]/)
    .refine((value) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }, 'Unknown IANA time zone.'),
  localTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
});
