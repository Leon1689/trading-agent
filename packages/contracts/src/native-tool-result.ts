import { z } from 'zod';
import { ComputerToolResultSchema } from './computer-execution.ts';

const amount = z.number().finite();
const usage = z.looseObject({
  input: amount,
  output: amount,
  cacheRead: amount,
  cacheWrite: amount,
  totalTokens: amount,
  cost: z.looseObject({
    input: amount,
    output: amount,
    cacheRead: amount,
    cacheWrite: amount,
    total: amount,
    totalFromProvider: z.boolean().optional(),
  }),
});

/** Shared native/domain tool presentation, preserving SDK metadata and explicit usage. */
export const NativeToolResultSchema = ComputerToolResultSchema.extend({
  usage: usage.optional(),
}).transform((result) => ({ ...result, details: result.details }));
export type NativeToolResult = z.infer<typeof NativeToolResultSchema>;
