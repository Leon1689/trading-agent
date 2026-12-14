import {
  ConversionEntrySchema,
  ConversionRecordSchema,
} from '../../contracts/src/paper-conversion.ts';
import type {
  ConversionEntry,
  ConversionRecord,
  ConversionChallenge,
  ConversionBasis,
  ConversionObservation,
} from '../../contracts/src/paper-conversion.ts';
import { FxSubmissionSchema, FxCancelReplySchema } from '../../contracts/src/ibkr-conversion.ts';
import { requireConversion as check, conversionStage } from '../../domain/src/paper-conversion.ts';
import type { ConversionPorts } from './conversion-checks.ts';
export interface ConversionResult {
  record: ConversionRecord;
  replyId: string | null;
}
export function appendConversion(
  p: ConversionPorts,
  prior: ConversionEntry | null,
  change: ConversionResult,
): ConversionEntry {
  const accountId = change.record.basis.estimate.instrument.accountId;
  const now = new Date(p.d.now()).toISOString();
  check(!prior || Date.parse(now) >= Date.parse(prior.record.updatedAt), 'CONVERSION_CLOCK');
  const record = ConversionRecordSchema.parse({ ...change.record, updatedAt: now });
  const body = {
    accountId,
    revision: (prior?.revision ?? 0) + 1,
    record,
    previousHash: prior?.hash ?? null,
    gatewayKey: p.key(),
    replyId: change.replyId,
  };
  const entry = ConversionEntrySchema.parse({ ...body, hash: p.d.hash(body) });
  p.save(entry);
  return entry;
}
export function reserveConversion(
  p: ConversionPorts,
  prior: ConversionEntry | null,
  card: ConversionChallenge,
  basis: ConversionBasis,
): ConversionEntry {
  const startedAt =
    card.action === 'CONVERT' ? new Date(p.d.now()).toISOString() : prior!.record.startedAt;
  const record = ConversionRecordSchema.parse({
    conversionId: card.conversionId,
    clientOrderId: card.clientOrderId,
    orderId: card.orderId,
    stage: 'SUBMITTING',
    action: card.action,
    startedAt,
    updatedAt: new Date(p.d.now()).toISOString(),
    basis,
    observation: card.observation,
    warnings: [],
    brokerStatus: null,
    settled: false,
  });
  return appendConversion(p, prior, { record, replyId: null });
}
export function dispatchResult(
  row: ConversionRecord,
  prior: ConversionEntry | null,
  raw: unknown,
  stopped: boolean,
): ConversionResult {
  const previous = prior?.record;
  const update = (
    patch: Partial<ConversionRecord>,
    replyId: string | null = null,
  ): ConversionResult => ({ record: { ...row, ...patch }, replyId });
  const unknown = update({ stage: 'UNKNOWN' });
  if (stopped) {
    if (row.action === 'CONVERT') return update({ stage: 'ABORTED' });
    check(previous);
    return { record: previous, replyId: prior!.replyId };
  }
  if (row.action === 'CANCEL') {
    const item = FxCancelReplySchema.safeParse(raw).data;
    const i = row.basis.estimate.instrument;
    if (
      !item ||
      item.order_id !== row.orderId ||
      !(
        (item.account === i.accountId && item.conid === i.conid) ||
        (item.account === null && item.conid === -1)
      )
    )
      return unknown;
    return update({ stage: 'CANCEL_PENDING', brokerStatus: 'PendingCancel' });
  }
  if (row.action === 'DECLINE')
    return Array.isArray(raw) && raw.length === 0 ? update({ stage: 'DECLINED' }) : unknown;
  const answer = FxSubmissionSchema.safeParse(raw);
  if (!answer.success) return unknown;
  if (!Array.isArray(answer.data))
    return row.action === 'CONVERT' ? update({ stage: 'REJECTED' }) : unknown;
  const response = answer.data[0];
  if (!response) return unknown;
  if ('id' in response) {
    if (response.id === prior?.replyId) return unknown;
    return update({ stage: 'AWAITING_REPLY', warnings: response.message }, response.id);
  }
  if (response.local_order_id !== undefined && response.local_order_id !== row.clientOrderId)
    return unknown;
  return update({
    stage: response.order_status === 'Rejected' ? 'REJECTED' : 'ACKNOWLEDGED',
    orderId: response.order_id,
    brokerStatus: response.order_status,
    warnings: [response.warning_message, response.text].filter((s): s is string => !!s),
  });
}
export function observedConversion(
  row: ConversionRecord,
  o: ConversionObservation,
): ConversionResult {
  const stage = conversionStage(o, row.observation);
  // Once a cancellation has reached the broker a stale working report cannot authorize a second one.
  const pending =
    (row.stage === 'CANCEL_PENDING' ||
      (row.action === 'CANCEL' && ['SUBMITTING', 'UNKNOWN'].includes(row.stage))) &&
    ['PARTIAL', 'WORKING'].includes(stage);
  return {
    record: {
      ...row,
      orderId: o.orderId,
      stage: pending ? 'CANCEL_PENDING' : stage,
      brokerStatus: o.status,
      observation: o,
      warnings: [],
    },
    replyId: null,
  };
}
