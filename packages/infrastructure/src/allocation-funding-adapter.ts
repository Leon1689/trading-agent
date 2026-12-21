import { FundingTrackingService } from '../../application/src/funding-tracking.ts';
import { trackingOrderVersion, requireTracking } from '../../application/src/funding-decision.ts';
import type { ProtectionSource } from './execution-protection-adapter.ts';
import { trackingAdapter, type ReviewedRead } from './funding-tracking-adapter.ts';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { createCollateralSource } from './wheel-collateral-adapter.ts';
import type { DatabaseSync } from 'node:sqlite';
interface OrderStoreBoundary {
  db: DatabaseSync;
  require(kind: string, id: string): unknown;
  transaction<T>(work: () => T): T;
  put(kind: string, id: string, value: object, revision: number): unknown;
  append(value: object): unknown;
}
import {
  reviewAllocationFunds,
  requireAllocationFunds,
  type FundingPorts,
} from '../../application/src/allocation-funding.ts';
import {
  AllocationOriginSchema,
  AllocationFundingReceiptSchema,
} from '../../contracts/src/allocation-funding.ts';
import {
  AllocationPlanSchema,
  AllocationReportSchema,
} from '../../contracts/src/strategy-allocation.ts';
import { StrategyVersionSchema } from '../../contracts/src/trading-library.ts';
import { OrderRecordSchema } from '../../contracts/src/orders.ts';
import { savedAccountSnapshotSchema } from '../../contracts/src/accounts.ts';
import { snapshotQuality } from '../../domain/src/accounts.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import type { OrderRecord } from '../../domain/src/order-state.ts';
const identifiers = z.array(z.object({ id: z.string().min(1).max(160) }));
const meta = z
  .object({ id: z.string(), revision: z.number().int().positive(), updatedAt: z.string() })
  .passthrough();
const link = z.object({ draftId: z.string(), snapshotKey: z.string(), symbol: z.string() });
const hash = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
function stored(value: unknown, dropId = false, dropRevision = true): Record<string, unknown> {
  const { updatedAt: _updatedAt, id, revision, ...rest } = meta.parse(value);
  return { ...rest, ...(dropId ? {} : { id }), ...(dropRevision ? {} : { revision }) };
}
function reject(): never {
  throw new TradingError(
    'ALLOCATION_SOURCE_CHANGED',
    '计划来源或账户记录已变化，请重新读取。',
    409,
  );
}
type Input = {
  trackingSource?: ProtectionSource;
  reviewedProtection?: ReviewedRead;
  store: OrderStoreBoundary;
  now(): number;
  readAccounts(): readonly string[];
  executionAccounts(): readonly string[];
  liveAccounts(): readonly string[];
  fixture: boolean;
};
type Adapter = {
  tracking: FundingTrackingService;
  review: (
    input: unknown,
    context: { actor: string; signal?: AbortSignal },
  ) => ReturnType<typeof reviewAllocationFunds>;
  require: (row: OrderRecord) => string | null;
};
export function createAllocationFunding(input: Input): Adapter {
  const { store } = input;
  const latest = createCollateralSource({
    database: store.db,
    allowed: input.readAccounts,
    required: true,
    read: (id) => store.require('snapshot', id),
    fixture: input.fixture,
  });
  const exists = (kind: string, id: string): boolean =>
    !!store.db.prepare('SELECT 1 FROM records WHERE kind=? AND id=?').get(kind, id);
  const readOrder = (id: string): OrderRecord =>
    OrderRecordSchema.parse(store.require('tradeIntent', id));
  const ports: FundingPorts = {
    now: input.now,
    fixture: input.fixture,
    hash,
    transaction: (work) => store.transaction(work),
    allowed: (id) => input.executionAccounts().includes(id),
    plan: (id) =>
      AllocationPlanSchema.parse(stored(store.require('strategyAllocation', id), false, false)),
    report: (id) =>
      AllocationReportSchema.parse(stored(store.require('strategyAllocationReport', id))),
    ready(plan) {
      return plan.sleeves.every((s) => {
        const version = StrategyVersionSchema.parse(
          store.require('taskStrategyVersion', s.strategyVersionId),
        );
        return (
          version.status === 'READY' &&
          version.id === s.strategyVersionId &&
          version.fields.currency === 'USD' &&
          !exists('taskStrategyArchive', version.strategyId) &&
          version.requiredScopes.every((scope) => plan.requiredScopes.includes(scope))
        );
      });
    },
    draft(snapshotKey, symbol) {
      const id = hash([snapshotKey, symbol]);
      if (!exists('strategyAllocationDraft', id)) return null;
      const data = link.parse(store.require('strategyAllocationDraft', id));
      if (data.snapshotKey !== snapshotKey || data.symbol !== symbol) reject();
      return readOrder(data.draftId);
    },
    origin(id) {
      if (!exists('strategyAllocationOrigin', id)) {
        if (
          store.db
            .prepare(
              "SELECT 1 FROM records WHERE kind='strategyAllocationDraft' AND json_extract(body,'$.draftId')=? AND json_extract(body,'$.fundingReview')=1 LIMIT 1",
            )
            .get(id)
        )
          reject();
        return null;
      }
      return AllocationOriginSchema.parse(
        stored(store.require('strategyAllocationOrigin', id), true),
      );
    },
    orders(accountId) {
      const ids = identifiers.parse(
        store.db
          .prepare(
            "SELECT id FROM records WHERE kind='tradeIntent' AND json_extract(body,'$.fields.accountId')=? ORDER BY id LIMIT 20001",
          )
          .all(accountId),
      );
      if (ids.length > 20000) reject();
      return ids.map((q) => readOrder(q.id));
    },
    source(id) {
      const evidence = latest(id);
      if (!evidence || 'issue' in evidence) {
        if (evidence?.issue === 'PERMISSION')
          throw new TradingError('ALLOCATION_READ_DENIED', '账户未允许独立券商只读访问。', 403);
        throw new TradingError('ALLOCATION_READ_REQUIRED', '尚无可用的固定账户快照。', 409);
      }
      const record = savedAccountSnapshotSchema.parse(evidence.value);
      const mode = record.mode === 'live' || record.mode === 'synthetic' ? record.mode : 'unknown';
      if (mode === 'live' && (!input.liveAccounts().includes(id) || record.source !== 'ibkr'))
        throw new TradingError('ALLOCATION_READ_DENIED', '只读账户和保存的来源不匹配。', 403);
      return {
        policyRevision: evidence.policyRevision,
        snapshot: {
          ...record,
          mode,
          accountId: record.accountId ?? record.data.accountId,
          source: record.source ?? null,
          asOf: record.asOf ?? null,
          receivedAt: record.receivedAt ?? null,
          missing: record.missing ?? [],
          inputAuthority:
            mode === 'synthetic'
              ? 'SYNTHETIC_FIXTURE'
              : mode === 'live'
                ? 'BROKER_REPORTED'
                : 'UNKNOWN',
          strategyLedgerUpdated: false,
          quality: snapshotQuality(mode),
        },
      };
    },
    receipt(id) {
      if (!exists('strategyAllocationReview', id)) return null;
      const receipt = AllocationFundingReceiptSchema.parse(
        stored(store.require('strategyAllocationReview', id), true),
      );
      if (receipt.draftId !== id) reject();
      return receipt;
    },
    save(receipt) {
      const id = receipt.draftId;
      const old = exists('strategyAllocationReview', id)
        ? meta.parse(store.require('strategyAllocationReview', id)).revision
        : 0;
      store.put('strategyAllocationReview', id, AllocationFundingReceiptSchema.parse(receipt), old);
      store.append({
        operation: 'allocation.funding.review',
        planId: receipt.planId,
        reportId: receipt.reportId,
        draftId: id,
        orderSubmitted: false,
      });
    },
  };
  const tracking = trackingAdapter(
    store,
    ports,
    input.executionAccounts,
    input.trackingSource,
    input.reviewedProtection,
  );
  return {
    tracking: new FundingTrackingService(tracking),
    review: (raw, context) => reviewAllocationFunds(ports, raw, context),
    require(order) {
      if (
        order.replacementOrigin &&
        order.fields.accountId &&
        tracking.history(order.fields.accountId).length
      ) {
        const seen = new Set([order.id]);
        let ancestor = order;
        while (ancestor.replacementOrigin) {
          const id = ancestor.replacementOrigin.sourceOrderId;
          requireTracking(!seen.has(id) && !ports.origin(id), 'TRACKING_REPLACEMENT');
          seen.add(id);
          ancestor = readOrder(id);
          requireTracking(
            ancestor.id === id && ancestor.fields.accountId === order.fields.accountId,
            'TRACKING_REPLACEMENT',
          );
        }
      }
      const digest = requireAllocationFunds(ports, order);
      if (!digest) return null;
      const current = ports.origin(order.id);
      requireTracking(current);
      const binding = trackingOrderVersion(
        tracking,
        current.accountId,
        current.planId,
        ports.fixture,
        order.id,
      );
      return binding ? hash([digest, binding]) : digest;
    },
  };
}
