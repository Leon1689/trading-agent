import { z } from 'zod';

/** Desktop polling receives identities and read state, never notification text or orders. */
export const NotificationFeedSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(160),
        read: z.boolean(),
      }),
    )
    .max(200)
    .refine(
      (items) => new Set(items.map((item) => item.id)).size === items.length,
      'Notification IDs must be unique.',
    ),
});
export type NotificationIdentity = z.infer<typeof NotificationFeedSchema>['items'][number];
