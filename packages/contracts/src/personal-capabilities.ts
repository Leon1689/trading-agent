import { BrokerConnectionCatalogSchema } from './broker-connections.ts';
import { IntegrationCapabilitiesSchema } from './integration-capabilities.ts';
import { z } from 'zod';
const positive = z.number().int().positive().safe();
export const PersonalCapabilityConfigurationSchema = z.strictObject({
  integrations: IntegrationCapabilitiesSchema,
  brokerConnections: BrokerConnectionCatalogSchema.optional(),
  model: z.strictObject({
    enabled: z.boolean(),
    runnerAvailable: z.boolean(),
    maxModelCalls: positive,
    maxToolCalls: positive,
    maxTokens: positive,
    maxMessages: positive,
    timeoutMs: positive,
  }),
  monitoring: z.strictObject({
    enabled: z.boolean(),
    maxActiveMonitors: positive,
    pollMs: positive,
  }),
  uploads: z.strictObject({
    requestBytes: positive,
    textFileBytes: positive,
    imageBytes: positive,
  }),
  dataSources: z.strictObject({
    mode: z.enum(['live', 'synthetic']),
    fmp: z.boolean(),
    alpaca: z.boolean(),
    ibkrRead: z.boolean(),
    prediction: z.boolean(),
  }),
  execution: z.enum(['READ_ONLY', 'LOCAL_PAPER', 'IBKR_PAPER']),
  remindersEnabled: z.boolean(),
  tradingTaskCount: positive,
});
export type PersonalCapabilityConfiguration = z.infer<typeof PersonalCapabilityConfigurationSchema>;
export const PersonalCapabilitiesSchema = PersonalCapabilityConfigurationSchema.extend({
  edition: z.literal('PERSONAL'),
  paywall: z.literal(false),
  billingManagedHere: z.literal(false),
  externalConnectionsVerified: z.literal(false),
  humanConfirmationRequired: z.literal(true),
  liveAllowed: z.literal(false),
});
export type PersonalCapabilities = z.infer<typeof PersonalCapabilitiesSchema>;
