import { z } from 'zod';
export const BrokerConnectionCatalogSchema = z
  .array(
    z
      .strictObject({
        id: z.enum(['IBKR', 'MOOMOO', 'ROCKFLOW', 'WEBULL']),
        inputMode: z.enum(['live', 'synthetic']),
        implementation: z.enum(['READ_ADAPTER', 'PLANNED']),
        state: z.enum(['BLOCKED', 'CONFIGURED_UNVERIFIED']),
        connectionVerified: z.literal(false),
        environmentVerified: z.literal(false),
        liveWritesAllowed: z.literal(false),
        capabilities: z.array(z.enum(['ACCOUNTS', 'POSITIONS', 'CASH'])).max(3),
        region: z.string().min(1).max(500),
        permissions: z.string().min(1).max(500),
        limitation: z.string().min(1).max(700),
        documentation: z.string().url().startsWith('https://'),
        reviewedOn: z.enum(['2026-12-11', '2026-12-13']),
      })
      .superRefine((row, context) => {
        if (row.inputMode === 'synthetic' && row.state !== 'BLOCKED')
          context.addIssue({
            code: 'custom',
            message: 'Synthetic inputs cannot claim a configured broker',
          });
        const planned = row.implementation === 'PLANNED';
        if (planned && (row.state !== 'BLOCKED' || row.capabilities.length))
          context.addIssue({
            code: 'custom',
            message: 'A planned adapter cannot claim an active connection or operations',
          });
        if (new Set(row.capabilities).size !== row.capabilities.length)
          context.addIssue({ code: 'custom', message: 'Duplicate broker capability' });
      }),
  )
  .length(4)
  .refine((rows) => new Set(rows.map((row) => row.inputMode)).size === 1)
  .refine((rows) => new Set(rows.map((row) => row.id)).size === 4);
export type BrokerConnectionCatalog = z.infer<typeof BrokerConnectionCatalogSchema>;
export const BrokerConnectionConfigurationSchema = z.strictObject({
  mode: z.enum(['live', 'synthetic']),
  ibkr: z.boolean(),
  moomoo: z.boolean(),
  webull: z.boolean().optional(),
  rockflow: z.boolean().optional(),
});
export type BrokerConnectionConfiguration = z.infer<typeof BrokerConnectionConfigurationSchema>;
