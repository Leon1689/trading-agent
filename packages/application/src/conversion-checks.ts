import type { OrderDependencies } from '../../domain/src/order-state.ts';
import { orderState } from '../../domain/src/order-state.ts';
import {
  requireConversion as check,
  pendingConversion,
  freshConversion,
  conversionQuote,
  conversionStage,
} from '../../domain/src/paper-conversion.ts';
import {
  ConversionStatusSchema,
  ConversionEstimateSchema,
  ConversionBasisSchema,
  ConversionObservationSchema,
} from '../../contracts/src/paper-conversion.ts';
import type { ConversionLimit } from '../../contracts/src/conversion-policy.ts';
import type {
  ConversionEntry,
  ConversionTerms,
  ConversionRequest,
  ConversionReviewRequest,
  ConversionStatus,
  ConversionBasis,
  ConversionObservation,
  ConversionRecord,
  ConversionEstimate,
  FxInstrument,
} from '../../contracts/src/paper-conversion.ts';

export interface ConversionActor {
  actor: 'human';
  humanSessionId: string;
  selectedAccountId?: string;
  signal: AbortSignal;
}
export interface ConversionPorts {
  d: OrderDependencies;
  policy(accountId: string): ConversionLimit | null;
  key(): string;
  readRevision(): number;
  history(accountId: string): ConversionEntry[];
  allocated(accountId: string): boolean;
  save(entry: ConversionEntry): void;
  estimate(
    terms: ConversionTerms,
    id: string,
    signal: AbortSignal,
    frozen?: ConversionEstimate,
  ): Promise<unknown>;
  session(instrument: FxInstrument, signal: AbortSignal): Promise<unknown>;
  inspect(
    instrument: FxInstrument,
    client: string,
    id: string | null,
    signal: AbortSignal,
  ): Promise<unknown>;
  submit(
    instrument: FxInstrument,
    client: string,
    signal: AbortSignal,
    guard: () => void,
  ): Promise<unknown>;
  reply(
    instrument: FxInstrument,
    id: string,
    accept: boolean,
    signal: AbortSignal,
    guard: () => void,
  ): Promise<unknown>;
  cancel(
    instrument: FxInstrument,
    id: string,
    signal: AbortSignal,
    guard: () => void,
  ): Promise<unknown>;
}
export function conversionScope(
  input: Pick<ConversionRequest, 'accountId'> & { allowedScopes?: string[] },
  ctx: ConversionActor,
  release = false,
): void {
  ctx.signal.throwIfAborted();
  check(
    ctx.actor === 'human' &&
      ctx.humanSessionId &&
      ctx.selectedAccountId === input.accountId &&
      (release ||
        ['market', 'portfolio', 'trade', 'compute', 'broker'].every((s) =>
          input.allowedScopes?.includes(s),
        )),
    'CONVERSION_SCOPE',
    403,
  );
}
export type ConversionContext = {
  status: ConversionStatus;
  prior: ConversionEntry | null;
  local: string;
  readRevision: number;
  guard: string;
};
function latestOfEach(entries: ConversionEntry[]): ConversionRecord[] {
  const unique = new Map<string, ConversionRecord>();
  for (const { record } of entries) unique.set(record.conversionId, record);
  return [...unique.values()].reverse();
}
export function dayTotal(recent: ConversionRecord[], now: number): string {
  let sum = 0n;
  for (const r of recent) {
    if (
      Date.parse(r.updatedAt) <= now - 86400000 ||
      ['ABORTED', 'REJECTED', 'DECLINED'].includes(r.stage)
    )
      continue;
    if (
      (r.stage === 'CANCELLED' || r.stage === 'EXPIRED') &&
      r.observation &&
      Number(r.observation.filled) === 0
    )
      continue;
    sum += BigInt(r.basis.estimate.instrument.debitMinor) + BigInt(r.basis.limit.feeReserveMinor);
  }
  return String(sum);
}
function obligations(
  p: ConversionPorts,
  id: string,
): { guard: string; allocated: boolean; busy: boolean } {
  const d = p.d;
  const orders = d.repository.accountOrders(id);
  const busy =
    d.repository.pendingExcept('fx:' + id).length > 0 ||
    orders.some(
      (r) =>
        r.approval ||
        r.pendingAction ||
        [
          'SUBMITTING',
          'UNKNOWN',
          'AWAITING_BROKER_REPLY',
          'CANCEL_PENDING',
          'ACKNOWLEDGED',
          'PARTIALLY_FILLED',
        ].includes(orderState(r).kind),
    );
  const allocated = p.allocated(id);
  const guard = d.hash([
    p.key(),
    p.policy(id),
    p.readRevision(),
    allocated,
    busy,
    orders.map((r) => [r.id, r.revision, r.status]),
  ]);
  return { guard, allocated, busy };
}
export function currentConversion(
  p: ConversionPorts,
  input: ConversionRequest,
  ctx: ConversionActor,
): ConversionContext {
  conversionScope(input, ctx);
  const { accountId: id, selectionRevision } = input;
  const limit = p.policy(id);
  const now = p.d.now();
  const entries = limit ? p.history(id) : [];
  const prior = entries.at(-1) ?? null;
  const records = latestOfEach(entries);
  const latest = prior?.record ?? null;
  const total = dayTotal(records, now);
  const local = limit ? obligations(p, id) : { guard: '', allocated: false, busy: false };
  const open = pendingConversion(latest?.stage);
  const warning = latest?.stage === 'AWAITING_REPLY';
  const elapsed = latest ? now - Date.parse(latest.updatedAt) : 0;
  const same = !open || prior?.gatewayKey === p.key();
  const available = !!limit && same && elapsed >= 0;
  const inFlight = latest?.stage === 'SUBMITTING' && elapsed < 60000;
  const canQuery = available && open && !inFlight;
  const canDecline = available && warning && !!prior?.replyId;
  const expired = warning && now - Date.parse(latest.startedAt) >= 120000;
  const sameLimit = !!limit && !!latest && p.d.hash(limit) === p.d.hash(latest.basis.limit);
  const canAccept = canDecline && !expired && !local.allocated && !local.busy && sameLimit;
  const canCancel = !!(
    canQuery &&
    (latest?.stage === 'WORKING' || latest?.stage === 'PARTIAL') &&
    latest.orderId
  );
  let issue: ConversionStatus['issue'] = null;
  if (!limit) issue = 'DISABLED';
  else if (!same) issue = 'CONNECTION_CHANGED';
  else if (elapsed < 0) issue = 'CLOCK';
  else if (inFlight) issue = 'BUSY';
  else if (warning) issue = expired ? 'EXPIRED' : 'WARNING';
  else if (open) issue = 'UNCERTAIN';
  else if (local.busy) issue = 'BUSY';
  else if (local.allocated) issue = 'ALLOCATED';
  else if (BigInt(total) + BigInt(limit.feeReserveMinor) >= BigInt(limit.maxDailyDebitMinor))
    issue = 'LIMIT';
  const status = ConversionStatusSchema.parse({
    accountId: id,
    selectionRevision,
    environment: 'PAPER',
    revision: prior?.revision ?? 0,
    limit,
    issue,
    prior24hMinor: total,
    canConvert: !issue,
    canAccept,
    canDecline,
    canCancel,
    canQuery,
    latest,
    recent: records.slice(0, 12).map((r) => ({
      conversionId: r.conversionId,
      target: r.basis.estimate.instrument.target,
      debitMinor: r.basis.estimate.instrument.debitMinor,
      stage: r.stage,
      updatedAt: r.updatedAt,
    })),
  });
  return {
    prior,
    status,
    local: local.guard,
    readRevision: p.readRevision(),
    guard: p.d.hash([local.guard, prior?.hash ?? null, total]),
  };
}
export function conversionPreflight(
  p: ConversionPorts,
  i: ConversionReviewRequest,
  ctx: ConversionActor,
): ConversionContext {
  const before = currentConversion(p, i, ctx);
  const s = before.status;
  check(s.limit, 'CONVERSION_DISABLED', 403);
  p.d.ensureEnabled();
  check(
    i.revision === s.revision &&
      (i.action === 'CONVERT' || s.latest?.conversionId === i.conversionId),
  );
  const ok = {
    CONVERT: s.canConvert,
    ACCEPT: s.canAccept,
    DECLINE: s.canDecline,
    CANCEL: s.canCancel,
  };
  check(ok[i.action], s.issue === 'LIMIT' ? 'CONVERSION_LIMIT' : 'CONVERSION_BUSY');
  if (i.action === 'CONVERT') {
    check(s.limit.targets.includes(i.target), 'CONVERSION_PAIR');
    check(
      BigInt(i.debitMinor) + BigInt(s.prior24hMinor) + BigInt(s.limit.feeReserveMinor) <=
        BigInt(s.limit.maxDailyDebitMinor),
      'CONVERSION_LIMIT',
    );
  }
  return before;
}
async function selected(read: Promise<unknown>, signal: AbortSignal): Promise<unknown> {
  try {
    return await read;
  } finally {
    if (signal.aborted) signal.throwIfAborted();
  }
}
export async function readConversion(
  p: ConversionPorts,
  record: ConversionRecord,
  signal: AbortSignal,
): Promise<ConversionObservation> {
  const i = record.basis.estimate.instrument;
  const result = ConversionObservationSchema.safeParse(
    await selected(p.inspect(i, record.clientOrderId, record.orderId, signal), signal),
  );
  const o = result.data;
  const now = p.d.now();
  check(
    o &&
      o.accountId === i.accountId &&
      o.clientOrderId === record.clientOrderId &&
      o.conid === i.conid &&
      o.pair === i.pair &&
      (!record.orderId || record.orderId === o.orderId) &&
      Date.parse(o.observedAt) >= Date.parse(record.updatedAt) &&
      Date.parse(o.observedAt) <= now &&
      now - Date.parse(o.observedAt) < 30000,
    'CONVERSION_OBSERVATION',
  );
  conversionStage(o, record.observation);
  return o;
}
const businessFacts = (e: ConversionEstimate): unknown => {
  const { quoteAt: _quote, ledgerAt: _ledger, summaryAt: _summary, checkedAt: _time, ...facts } = e;
  return facts;
};
export async function prepareConversion(
  p: ConversionPorts,
  i: ConversionReviewRequest,
  ctx: ConversionActor,
  before: ConversionContext,
  frozen?: ConversionBasis,
): Promise<ConversionBasis> {
  const s = before.status;
  const old = s.latest;
  const prior = old?.basis;
  const oldInstrument = prior?.estimate.instrument;
  const { signal } = ctx;
  const limit = s.limit;
  check(limit && (i.action === 'CONVERT' || (old && prior && oldInstrument)));
  if (i.action === 'DECLINE') {
    await selected(p.session(oldInstrument!, signal), signal);
    return prior!;
  }
  if (i.action === 'CANCEL') {
    const o = await readConversion(p, old!, signal);
    const previous = old!.observation;
    check(
      previous && p.d.hash({ ...o, observedAt: previous.observedAt }) === p.d.hash(previous),
      'CONVERSION_OBSERVATION',
    );
    return prior!;
  }
  const terms: ConversionTerms = {
    accountId: i.accountId,
    source: 'USD',
    target: i.action === 'CONVERT' ? i.target : oldInstrument!.target,
    debitMinor: i.action === 'CONVERT' ? i.debitMinor : oldInstrument!.debitMinor,
  };
  const expected = i.action === 'ACCEPT' ? prior : undefined;
  const estimate = ConversionEstimateSchema.parse(
    await selected(p.estimate(terms, p.d.createClientId(), signal, expected?.estimate), signal),
  );
  conversionScope(i, ctx);
  const inst = estimate.instrument;
  check(
    inst.accountId === terms.accountId &&
      inst.target === terms.target &&
      inst.debitMinor === terms.debitMinor,
    'CONVERSION_PAIR',
  );
  freshConversion(estimate, p.d.now());
  if (i.action === 'CONVERT' && old && ['FILLED', 'CANCELLED', 'EXPIRED'].includes(old.stage)) {
    check(
      Date.parse(estimate.ledgerAt) >= Date.parse(old.updatedAt) &&
        Date.parse(estimate.summaryAt) >= Date.parse(old.updatedAt),
      'CONVERSION_STALE',
    );
  }
  const prior24hMinor = expected?.prior24hMinor ?? s.prior24hMinor;
  const amounts = conversionQuote(estimate, limit, prior24hMinor);
  for (const x of [expected, frozen])
    if (x) {
      check(
        p.d.hash(businessFacts(estimate)) === p.d.hash(businessFacts(x.estimate)),
        'CONVERSION_CHANGED',
      );
      for (const k of ['quoteAt', 'summaryAt', 'ledgerAt', 'checkedAt'] as const)
        check(Date.parse(estimate[k]) >= Date.parse(x.estimate[k]), 'CONVERSION_STALE');
    }
  return ConversionBasisSchema.parse({
    estimate,
    limit,
    ...amounts,
    marketOrder: true,
    creditGuaranteed: false,
    cashTransfer: false,
  });
}
export function verifyConversionDispatch(
  p: ConversionPorts,
  i: ConversionReviewRequest,
  ctx: ConversionActor,
  reserved: ConversionEntry,
  original: ConversionContext,
  expires: number,
): void {
  conversionScope(i, ctx);
  const now = p.d.now();
  const policy = p.policy(i.accountId);
  const current = p.history(i.accountId).at(-1);
  check(
    current?.hash === reserved.hash &&
      p.readRevision() === original.readRevision &&
      policy &&
      p.key() === reserved.gatewayKey &&
      now < expires &&
      now >= Date.parse(reserved.record.updatedAt),
  );
  if (i.action === 'CONVERT' || i.action === 'ACCEPT') {
    const local = obligations(p, i.accountId);
    check(!local.busy && !local.allocated && local.guard === original.local, 'CONVERSION_CHANGED');
    freshConversion(reserved.record.basis.estimate, now);
  }
}
