import { z } from 'zod';
import { DailyScheduleSchema } from './daily-schedule.ts';
export const assistantJobIdSchema = z.string().min(1).max(160);
export const assistantJobInputSchema = z
  .object({
    id: assistantJobIdSchema.optional(),
    revision: z.number().int().positive().optional(),
    kind: z.enum(['HOLDINGS_BRIEF', 'CONDITION']),
    accountId: z
      .string()
      .regex(/^[A-Za-z0-9-]{1,40}$/)
      .optional(),
    conditionId: assistantJobIdSchema.optional(),
    intervalMs: z
      .number()
      .int()
      .positive()
      .max(30 * 86_400_000)
      .optional(),
    dailySchedule: DailyScheduleSchema.nullable().optional(),
    enabled: z.boolean(),
  })
  .strict()
  .refine((value) => !value.id || value.revision !== undefined, {
    message: '更新任务须提供版本。',
  });
