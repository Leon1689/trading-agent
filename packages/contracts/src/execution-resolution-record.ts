import { z } from 'zod';
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const id = z.string().min(1).max(160);
const action = { action: z.enum(['SELECT', 'REVOKE']), selectedFingerprint: hash.nullable() };
export const ExecutionResolutionRecordSchema = z
  .strictObject({
    key: hash,
    revision: z.number().int().positive(),
    observationRevision: z.number().int().positive(),
    ...action,
    note: z.string().trim().min(1).max(2000),
    at: z.iso.datetime(),
    eventId: id,
    authority: z.literal('HUMAN_DECLARED'),
  })
  .refine((value) => (value.action === 'SELECT') === (value.selectedFingerprint !== null));
