import { IbkrPaperAccountIdSchema } from './account-id.ts';
import { z } from 'zod';
const unsigned = z.string().regex(/^(?:0|[1-9]\d{0,23})$/);
const positive = unsigned.refine((x) => x !== '0');
const amount = z.string().regex(/^-?(?:0|[1-9]\d{0,40})$/);
const id = IbkrPaperAccountIdSchema;
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const stamp = z.iso.datetime({ offset: true });
const revision = z.number().int().positive();
const authority = z.enum(['SYNTHETIC_FIXTURE', 'IBKR_PAPER_READ']);
export const ProtectionPolicySchema = z.strictObject({
  pauseAtNavMinor: positive,
  maxGrossMinor: positive,
  minCashMinor: unsigned,
  maxDrawdownBps: z.number().int().min(1).max(10000),
  maxAgeSeconds: z.number().int().min(1).max(3600),
});
export const ProtectionRequestSchema = z.strictObject({
  accountId: id,
  revision,
  selectionRevision: revision,
  allowedScopes: z
    .array(z.enum(['portfolio', 'broker', 'trade']))
    .length(3)
    .refine((v) => new Set(v).size === 3),
  refresh: z.boolean(),
});
const stop = z.enum(['NAV_FLOOR', 'DRAWDOWN']);
const reason = z.enum([
  'NO_READ',
  'READ_PENDING',
  'READ_FAILED',
  'READ_CHANGED',
  'SOURCE',
  'TIME',
  'COVERAGE',
  'HOLDINGS',
  'OPEN_ORDERS',
  'LOCAL_ORDERS',
  'CURRENCY',
  'CASH',
  'FUNDS',
  'NET_VALUE',
  'NAV_FLOOR',
  'DRAWDOWN',
  'EXPOSURE',
  'BUFFER',
  'SHARES',
  'TERMS',
  'FEES',
  'PAUSED',
]);
const sample = z.strictObject({
  snapshotId: z.string().min(1).max(160),
  selectionKey: digest.optional(),
  digest,
  source: authority,
  readRevision: z.number().int().nonnegative(),
  receivedAt: stamp,
});
export const ProtectionStateSchema = z
  .strictObject({
    id,
    revision,
    updatedAt: stamp.optional(),
    policyRevision: revision,
    phase: z.enum(['WAITING', 'READING', 'FAILED', 'CHECKED', 'DISABLED']),
    sample: sample.nullable(),
    peakMinor: amount.nullable(),
    stop: stop.nullable(),
    latestReceivedAt: stamp.nullable(),
    sourceKey: digest.nullable().optional(),
  })
  .refine(
    (v) =>
      (v.phase === 'CHECKED') === (v.sample !== null) &&
      (!v.sample || v.sample.receivedAt === v.latestReceivedAt) &&
      (!v.stop || v.peakMinor !== null),
  );
export const ProtectionProofSchema = z
  .strictObject({
    fingerprint: digest,
    source: authority,
    receivedAt: stamp,
    expiresAt: stamp,
    revision,
  })
  .refine((v) => Date.parse(v.expiresAt) > Date.parse(v.receivedAt));
export const ProtectionReportSchema = z
  .strictObject({
    accountId: id,
    policyRevision: revision,
    selectionRevision: revision,
    revision,
    source: authority.nullable(),
    status: z.enum(['CHECKED', 'BLOCKED']),
    issues: z.array(reason).max(32),
    receivedAt: stamp.nullable(),
    oldestAt: stamp.nullable(),
    expiresAt: stamp.nullable(),
    netMinor: amount.nullable(),
    peakMinor: amount.nullable(),
    grossMinor: amount.nullable(),
    cashMinor: amount.nullable(),
    settledMinor: amount.nullable(),
    availableMinor: amount.nullable(),
    freeMinor: amount.nullable(),
    positionCount: z.number().int().min(0).max(10000).nullable(),
    stop: stop.nullable(),
    executionAuthorized: z.literal(false),
    orderSubmitted: z.literal(false),
  })
  .refine((v) => {
    if (
      (v.issues.length === 0) !== (v.status === 'CHECKED') ||
      new Set(v.issues).size !== v.issues.length
    )
      return false;
    if (v.stop && !v.issues.includes(v.stop)) return false;
    if (v.status === 'BLOCKED') return true;
    return (
      v.source !== null &&
      v.receivedAt !== null &&
      v.oldestAt !== null &&
      v.expiresAt !== null &&
      Date.parse(v.oldestAt) <= Date.parse(v.receivedAt) &&
      Date.parse(v.receivedAt) < Date.parse(v.expiresAt) &&
      [
        v.netMinor,
        v.peakMinor,
        v.grossMinor,
        v.cashMinor,
        v.settledMinor,
        v.availableMinor,
        v.freeMinor,
        v.positionCount,
      ].every((x) => x !== null) &&
      BigInt(v.peakMinor!) >= BigInt(v.netMinor!) &&
      BigInt(v.grossMinor!) >= 0n
    );
  });
export type ProtectionRequest = z.infer<typeof ProtectionRequestSchema>;
export type ProtectionState = z.infer<typeof ProtectionStateSchema>;
export type ProtectionReport = z.infer<typeof ProtectionReportSchema>;
export type ProtectionIssue = z.infer<typeof reason>;
