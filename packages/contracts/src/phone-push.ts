import { invitationPattern, receiptPattern, deskDigits, phoneDigits } from './phone-code.ts';
import { z } from 'zod';
import { RemoteSettingsSchema } from './private-mobile.ts';
import { PushPermitSchema } from './notification-push.ts';
export const appleAlert = '有一条新提醒，请打开电脑上的收件箱查看。';
export const AppleSendSchema = PushPermitSchema.extend({
  consent: z.literal('SEND_ONE_GENERIC_NOTICE_TO_MY_IPHONE'),
});
export type AppleSend = z.infer<typeof AppleSendSchema>;
export const ApplePairingSchema = z
  .strictObject({
    state: z.enum(['OFF', 'WAITING', 'PAIRED']),
    expiresAt: z.iso.datetime().nullable(),
    invite: z.string().regex(invitationPattern).nullable(),
    direct: z.literal(true).optional(),
    phoneOrigin: RemoteSettingsSchema.shape.origin.optional(),
  })
  .refine(
    (v) =>
      (!v.direct || v.state === 'WAITING') &&
      (!v.phoneOrigin || v.direct === true) &&
      (v.state === 'WAITING') === (v.invite !== null) &&
      (v.state === 'OFF') === (v.expiresAt === null),
  );
export type ApplePairing = z.infer<typeof ApplePairingSchema>;
export const ClaimCodeSchema = z.strictObject({ code: z.string().regex(deskDigits) });
export const ClaimedInviteSchema = z.strictObject({
  invite: z.string().regex(invitationPattern),
  expiresAt: z.iso.datetime(),
});
export const EncryptedReplySchema = z.strictObject({ reply: z.string().regex(receiptPattern) });
export const ReceiptCheckSchema = z.union([
  EncryptedReplySchema,
  z.strictObject({ code: z.string().regex(phoneDigits), via: z.enum(['DIRECT', 'RELAY']) }),
]);
export const ReceiptStatusSchema = z.strictObject({
  status: z.enum(['MATCH', 'MISMATCH', 'EXPIRED', 'UNAVAILABLE', 'BUSY']),
});
export type ReceiptStatus = z.infer<typeof ReceiptStatusSchema>;
export const ReceivedCodeSchema = z.strictObject({
  code: z.string().regex(phoneDigits),
  expiresAt: z.iso.datetime(),
});
export const EnrollPhoneSchema = z.union([
  EncryptedReplySchema.extend({ consent: z.literal('MY_PERSONAL_IPHONE') }),
  z.strictObject({ code: z.string().regex(phoneDigits), consent: z.literal('MY_PERSONAL_IPHONE') }),
]);
export const PhoneSubscriptionSchema = z.strictObject({
  endpoint: z.string().regex(/^https:\/\/web\.push\.apple\.com\/[A-Za-z0-9_-]{16,2048}$/),
  p256dh: z.string().regex(/^[\w-]{87}$/),
  auth: z.string().regex(/^[\w-]{22}$/),
});
export type PhoneSubscription = z.infer<typeof PhoneSubscriptionSchema>;
