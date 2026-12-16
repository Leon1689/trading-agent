import { StockBasisSaveSchema } from './stock-basis.ts';
import {
  LongOptionListSchema,
  LongOptionSaveSchema,
  LongOptionAuditSchema,
} from './long-options.ts';
import {
  LedgerOptionOpenSaveSchema,
  LedgerOptionOpenEvidenceSchema,
  LedgerOptionOpenAuditSchema,
} from './ledger-option-open.ts';
import {
  LedgerOptionCloseSaveSchema,
  LedgerOptionCloseEvidenceSchema,
  LedgerOptionCloseAuditSchema,
} from './ledger-option-close.ts';
import {
  LedgerCorrectionReversalSaveSchema,
  LedgerCorrectionReversalAuditSchema,
} from './ledger-correction-reversal.ts';
import { LedgerCorrectionSaveSchema, LedgerCorrectionAuditSchema } from './ledger-correction.ts';
import { LedgerEventOriginSchema } from './ledger-event-origin.ts';
import { z } from 'zod';
import {
  LedgerDeliverySaveSchema,
  LedgerDeliveryAuditSchema,
  LedgerDeliverySourceSchema,
} from './ledger-delivery.ts';

const nonnegative = z.number().finite().nonnegative();
const cents = nonnegative.int().max(Number.MAX_SAFE_INTEGER);
const revision = cents;
const symbol = z.string().regex(/^[A-Z0-9][A-Z0-9.\-^/]{0,23}$/);
const date = z.iso.date();
const data = z.record(z.string(), z.unknown());
const draft = z.looseObject({ action: z.enum(['savePosition', 'saveTrade', 'assign']), data });
const assignment = z.looseObject({
  deliveryEvidence: LedgerDeliverySourceSchema.optional(),
  date,
  shares: nonnegative,
  multiplier: nonnegative,
  strikeCents: cents,
  stockFeesCents: cents,
  removedCostCents: cents,
  lossTransferredCents: cents,
  beforeShares: nonnegative,
  beforeNominalCents: cents,
  afterShares: nonnegative,
  afterNominalCents: cents,
});
export const LedgerOpeningCoverageSchema = z.strictObject({
  throughDate: date,
  scope: z.literal('ALL_OPTION_CASH_FLOWS_THROUGH_DATE'),
  sourceRef: z
    .string()
    .min(1)
    .max(300)
    .refine((value) => value.trim().length > 0),
});
export const LedgerOpeningAuditSchema = z.strictObject({
  status: z.enum(['LEGACY_UNSPECIFIED', 'DECLARED_NO_RECORDED_OVERLAP', 'RECORDED_OVERLAP']),
  overlappingTradeIds: z.array(z.string()),
});
const position = z.looseObject({
  symbol,
  shares: nonnegative,
  nominalCostCents: cents,
  openingNetCents: z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
  openingCoverage: LedgerOpeningCoverageSchema.optional(),
  asOf: date,
  note: z.string(),
});
const trade = z.looseObject({
  id: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[\w-]+$/),
  symbol,
  strategy: z.enum(['CSP', 'CC']),
  status: z.enum(['open', 'closed', 'expired', 'assigned']),
  contracts: cents.min(1),
  grossCents: cents,
  buybackCents: cents,
  feesCents: cents,
  date,
  note: z.string(),
  assignment: assignment.optional(),
  closeEvidence: LedgerOptionCloseEvidenceSchema.optional(),
  openEvidence: LedgerOptionOpenEvidenceSchema.optional(),
});
/** Preserve extra historical metadata; validation never strips or rewrites persisted objects. */
export const LedgerStateSchema = z
  .looseObject({
    version: z.literal(2),
    revision,
    positions: z.record(symbol, position),
    trades: z.array(trade),
    longOptionEvents: LongOptionListSchema.optional(),
    proposals: z.array(
      z.looseObject({
        id: z.string().min(1).max(120),
        status: z.enum(['pending', 'approved', 'rejected']),
        command: draft,
        date: z.iso.datetime(),
        baseRevision: revision,
      }),
    ),
  })
  .superRefine((state, ctx) => {
    for (const [key, value] of Object.entries(state.positions)) {
      if (
        key !== value.symbol ||
        (value.shares === 0 && value.nominalCostCents !== 0) ||
        (value.openingCoverage && value.openingCoverage.throughDate > value.asOf)
      )
        ctx.addIssue({ code: 'custom', message: 'Invalid position identity or empty cost' });
    }
    for (const row of state.trades) {
      if (
        row.closeEvidence &&
        (row.status !== 'closed' || row.contracts !== row.closeEvidence.contracts || row.assignment)
      )
        ctx.addIssue({ code: 'custom', message: 'Invalid actual buyback record identity' });
    }
    for (const rows of [state.trades, state.proposals]) {
      if (new Set(rows.map((row) => row.id)).size !== rows.length)
        ctx.addIssue({ code: 'custom', message: 'Duplicate ledger identity' });
    }
  });
/** New writes use USD amounts. Legacy export columns are accepted only by the versioned import path.
 * Keep draft payload order intact for request-id replay. Domain code validates values and precision. */
const acceptedFields = {
  savePosition: new Set([
    'symbol',
    'shares',
    'nominalCost',
    'openingNetPremium',
    'openingCoverage',
    'asOf',
    'note',
  ]),
  saveTrade: new Set([
    'id',
    'symbol',
    'strategy',
    'status',
    'contracts',
    'openPremium',
    'buybackCost',
    'fees',
    'date',
    'note',
    'assignment',
    'openEvidence',
    'closeEvidence',
  ]),
  assign: new Set([
    'tradeId',
    'symbol',
    'strategy',
    'strike',
    'stockFees',
    'multiplier',
    'assignedNominalCost',
    'asOf',
  ]),
};
const entry = (action: keyof typeof acceptedFields): z.ZodType<Record<string, unknown>> =>
  data.refine((value) => Object.keys(value).every((key) => acceptedFields[action].has(key)));
export const LedgerAssignmentPreviewRequestSchema = z.strictObject({
  action: z.literal('previewAssignment'),
  revision,
  data: entry('assign'),
});
export const LedgerProposalArgumentsSchema = z.strictObject({
  revision,
  action: z.enum(['savePosition', 'saveTrade', 'assign']),
  request_id: z.string().trim().min(1).max(120),
  data_json: z.string().max(20000),
});
const pending = z
  .strictObject({
    action: z.enum(['savePosition', 'saveTrade', 'assign']),
    data,
    requestId: z.string().min(1).max(120),
  })
  .refine((v) => entry(v.action).safeParse(v.data).success);
export const LedgerCommandSchema = z.discriminatedUnion('action', [
  StockBasisSaveSchema.extend({ action: z.literal('applyStockBasis') }),
  LongOptionSaveSchema.extend({ action: z.literal('applyLongOption') }),
  LedgerOptionOpenSaveSchema.extend({ action: z.literal('applyOptionOpen') }),
  LedgerOptionCloseSaveSchema.extend({ action: z.literal('applyOptionClose') }),
  LedgerDeliverySaveSchema.extend({ action: z.literal('applyDelivery') }),
  LedgerCorrectionSaveSchema.extend({ action: z.literal('applyCorrection') }),
  LedgerCorrectionReversalSaveSchema.extend({ action: z.literal('reverseCorrection') }),
  z.strictObject({
    action: z.literal('setOpeningCoverage'),
    revision,
    symbol,
    coverage: LedgerOpeningCoverageSchema,
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    humanReviewed: z.literal(true),
  }),
  z.strictObject({ action: z.literal('savePosition'), revision, data: entry('savePosition') }),
  z.strictObject({ action: z.literal('saveTrade'), revision, data: entry('saveTrade') }),
  z.strictObject({ action: z.literal('assign'), revision, data: entry('assign') }),
  z.strictObject({ action: z.literal('propose'), revision, data: pending }),
  z.strictObject({ action: z.literal('approve'), revision, id: z.string().min(1).max(120) }),
  z.strictObject({ action: z.literal('reject'), revision, id: z.string().min(1).max(120) }),
  z.strictObject({ action: z.literal('removeTrade'), revision, id: z.string().min(1).max(120) }),
  z.strictObject({
    action: z.literal('import'),
    revision,
    data: z
      .object({ positions: z.record(z.string(), z.unknown()), trades: z.array(z.unknown()) })
      .catchall(z.unknown()),
  }),
  z.strictObject({ action: z.literal('undo'), revision, data: z.undefined().optional() }),
]);
export type LedgerCommand = z.infer<typeof LedgerCommandSchema>;
export const LedgerCursorSchema = z.strictObject({
  after: revision.default(0),
  limit: revision.min(1).max(500).default(100),
});
export const LedgerMetadataSchema = z.object({
  source_id: z.string().min(1),
  starts_after_revision: revision,
});
export const LedgerHistorySchema = z.array(
  z.object({ revision, date: z.iso.datetime(), action: z.string() }),
);
export const LedgerActionsSchema = z.array(z.object({ action: z.string() }));
export const LedgerBodySchema = z.object({ body: z.string() });
export const LedgerPreviousSchema = z.object({ before_json: z.string() });
export const LedgerEventSchema = z.looseObject({
  schemaVersion: z.literal(1),
  eventId: z.string().min(1),
  sourceId: z.string().min(1),
  revision,
  createdAt: z.iso.datetime(),
  type: z.enum(['ledger.proposal.created', 'ledger.proposal.confirmed', 'ledger.state.changed']),
  entityId: z.string().min(1),
  origin: LedgerEventOriginSchema.optional(),
  payload: z.looseObject({
    action: z.string(),
    revision,
    beforeHash: z.string().regex(/^[a-f0-9]{64}$/),
    afterHash: z.string().regex(/^[a-f0-9]{64}$/),
    requiresRefresh: z.literal(true),
    correction: LedgerCorrectionAuditSchema.optional(),
    correctionReversal: LedgerCorrectionReversalAuditSchema.optional(),
    delivery: LedgerDeliveryAuditSchema.optional(),
    optionClose: LedgerOptionCloseAuditSchema.optional(),
    longOption: LongOptionAuditSchema.optional(),
    optionOpen: LedgerOptionOpenAuditSchema.optional(),
  }),
});
