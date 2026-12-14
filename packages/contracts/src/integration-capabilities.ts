import { z } from 'zod';
import { ReadProviderOperationSchema } from './provider-operations.ts';

export const IntegrationConfigurationSchema = z.strictObject({
  sourceMode: z.enum(['live', 'synthetic']),
  fmp: z.boolean(),
  sec: z.boolean().optional(),
  federalreserve: z.boolean().optional(),
  alphavantage: z.enum(['DEMO', 'PERSONAL']).optional(),
  taifex: z.boolean().optional(),
  twse: z.boolean().optional(),
  treasury: z.boolean().optional(),
  alpaca: z.boolean(),
  ibkrRead: z.boolean(),
  prediction: z.boolean(),
  syntheticOperations: z.array(ReadProviderOperationSchema),
  executionMode: z.enum(['READ_ONLY', 'LOCAL_PAPER', 'IBKR_PAPER']),
  paperConfigured: z.boolean(),
  paperAmendments: z.boolean().optional(),
  paperConversions: z.boolean().optional(),
});
export type IntegrationConfiguration = z.infer<typeof IntegrationConfigurationSchema>;
export const IntegrationOperationSchema = z.enum([
  ...ReadProviderOperationSchema.options,
  'paper.session',
  'paper.search',
  'paper.options',
  'paper.preview',
  'paper.find',
  'paper.submit',
  'paper.cancel',
  'paper.reply',
  'paper.modify',
  'paper.fx',
  'paper.funds',
  'paper.conditional',
  'paper.oco',
  'paper.multileg',
]);
export const IntegrationCapabilitySchema = z
  .strictObject({
    id: z.enum([
      'fmp',
      'alpaca',
      'ibkr-read',
      'kalshi',
      'polymarket',
      'sec',
      'federalreserve',
      'alphavantage',
      'taifex',
      'twse',
      'treasury',
      'ibkr-paper',
    ]),
    mode: z.enum(['EXTERNAL', 'SYNTHETIC', 'PAPER']),
    configured: z.boolean(),
    connectionVerified: z.literal(false),
    access: z.enum(['READ_ONLY', 'PAPER_HUMAN_CONFIRM']),
    operations: z.array(IntegrationOperationSchema),
    unavailable: z.array(IntegrationOperationSchema),
    constraints: z.array(z.string().min(1).max(300)).max(12),
    liveAllowed: z.literal(false),
  })
  .superRefine((value, context) => {
    const paper = value.id === 'ibkr-paper';
    if (paper !== (value.mode === 'PAPER') || paper !== (value.access === 'PAPER_HUMAN_CONFIRM'))
      context.addIssue({ code: 'custom', message: '能力环境与访问范围不一致。' });
    const all = [...value.operations, ...value.unavailable];
    if (new Set(all).size !== all.length || all.some((name) => name.startsWith('paper.') !== paper))
      context.addIssue({ code: 'custom', message: '操作能力重复、跨范围或可用状态冲突。' });
  });
export type IntegrationCapability = z.infer<typeof IntegrationCapabilitySchema>;
export const IntegrationCapabilitiesSchema = z
  .array(IntegrationCapabilitySchema)
  .length(12)
  .refine((items) => new Set(items.map((item) => item.id)).size === 12, {
    message: '每个适配器必须独立且只声明一次。',
  });
