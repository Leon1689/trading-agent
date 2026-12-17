import { z } from 'zod';

export const PushConfigurationSchema = z.strictObject({
  enabled: z.boolean(),
  provider: z.literal('PUSHOVER'),
  recipient: z.literal('PERSONAL_DEVICES'),
});
export type PushConfiguration = z.infer<typeof PushConfigurationSchema>;
export const PushChannelSchema = z.strictObject({
  provider: z.enum(['PUSHOVER', 'APPLE_WEB_PUSH']),
  mode: z.literal('MANUAL_ONLY'),
  state: z.enum(['OFF', 'MISSING_CREDENTIALS', 'CONFIGURED']),
});
export type PushChannel = z.infer<typeof PushChannelSchema>;

const id = z.string().min(1).max(160);
const revision = z.number().int().positive().safe();
const iso = z.iso.datetime();
export const PushNoticeSchema = z.strictObject({ id, revision });
export type PushNotice = z.infer<typeof PushNoticeSchema>;
export const PushPermitSchema = PushNoticeSchema.extend({
  expiresAt: iso,
  proof: z.string().regex(/^[a-f0-9]{64}$/),
});
export type PushPermit = z.infer<typeof PushPermitSchema>;
export const PushSendSchema = PushPermitSchema.extend({
  consent: z.literal('SEND_ONE_GENERIC_NOTICE_TO_PERSONAL_PUSHOVER'),
});
export type PushSend = z.infer<typeof PushSendSchema>;
export const PushOutcomeSchema = z.enum([
  'QUEUED',
  'REJECTED',
  'RECIPIENT_UNVERIFIED',
  'CANCELLED',
  'UNKNOWN',
]);
export type PushOutcome = z.infer<typeof PushOutcomeSchema>;
export const PushRecordSchema = z
  .strictObject({
    id,
    revision: z.union([z.literal(1), z.literal(2)]),
    updatedAt: iso,
    noticeRevision: revision,
    startedAt: iso,
    attempt: z.uuid(),
    status: z.union([PushOutcomeSchema, z.literal('PENDING')]),
  })
  .refine((item) => (item.revision === 1) === (item.status === 'PENDING'));
export type PushRecord = z.infer<typeof PushRecordSchema>;
export const PushResultSchema = z.strictObject({
  id,
  noticeRevision: revision,
  startedAt: iso,
  status: PushOutcomeSchema,
});
export type PushResult = z.infer<typeof PushResultSchema>;
export const PushReviewSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('READY'), permit: PushPermitSchema }),
  z.strictObject({ status: z.enum(['OFF', 'MISSING_CREDENTIALS', 'INELIGIBLE']), id }),
  z.strictObject({ status: z.literal('RECORDED'), result: PushResultSchema }),
  z.strictObject({ status: z.literal('PENDING'), id, startedAt: iso }),
]);
export type PushReview = z.infer<typeof PushReviewSchema>;
// This text is compiled into the local preview and the fixed sender. No
// user-provided text, identifiers or links are ever forwarded to the service.
export const pushMessage = 'A new notification is available. Open your local inbox.';
