import { rollExecutionHistory } from '../../domain/src/wheel-roll-history.ts';
import type { ExecutionObservationItem } from '../../domain/src/execution-observations.ts';
import type {
  WheelRollCreate,
  WheelRollRecord,
  WheelRollObservation,
  WheelRollReview,
  WheelRollView,
} from '../../contracts/src/wheel-roll.ts';
import type { OrderRecord } from '../../domain/src/order-state.ts';
import { WheelRollCashReportSchema } from '../../contracts/src/wheel-roll-cash.ts';
import type {
  WheelRollCashInput,
  WheelRollCashReport,
  WheelRollCashSnapshot,
} from '../../contracts/src/wheel-roll-cash.ts';
import { rollExecutionCash } from '../../domain/src/wheel-roll-cash.ts';
import {
  estimateRoll,
  observeRollLeg,
  rollProgress,
  sameRollIdentity,
  validRollPair,
} from '../../domain/src/wheel-roll.ts';

export interface WheelRollPorts {
  snapshot(id: string): WheelRollCashSnapshot;
  executionHistory(
    snapshot: WheelRollCashSnapshot,
    orders: readonly OrderRecord[],
  ): ExecutionObservationItem[];
  order(id: string): OrderRecord;
  get(id: string): WheelRollRecord | null;
  list(accountId: string): WheelRollRecord[];
  save(record: Omit<WheelRollRecord, 'revision'>, expectedRevision: number): WheelRollRecord;
  ledger(symbol: string): { revision: number; hash: string };
  hash(value: object): string;
  transaction<T>(work: () => T): T;
  audit(event: object): void;
  now(): number;
  allowedAccountIds(): readonly string[];
  paperEnabled(): boolean;
  fail(code: string, message: string, status: number): Error;
}
export interface RollHuman {
  authority: 'HUMAN_UI';
  signal?: AbortSignal;
  assertCurrent?(): void;
}
/** Local grouping and observation only. There is no broker, approval, draft or ledger-write port. */
export class WheelRollService {
  private readonly ports: WheelRollPorts;
  constructor(ports: WheelRollPorts) {
    this.ports = ports;
  }
  private access(accountId: string, human: RollHuman): void {
    human.signal?.throwIfAborted();
    human.assertCurrent?.();
    if (
      human.authority !== 'HUMAN_UI' ||
      !this.ports.paperEnabled() ||
      !this.ports.allowedAccountIds().includes(accountId)
    )
      throw this.ports.fail(
        'ROLL_ACCESS_DENIED',
        '滚动跟踪仅限当前人工选择的 PAPER 白名单账户。',
        403,
      );
  }
  private observation(closeId: string, openId: string, symbol: string): WheelRollObservation {
    const ledger = this.ports.ledger(symbol);
    return {
      close: observeRollLeg(this.ports.order(closeId)),
      open: observeRollLeg(this.ports.order(openId)),
      ledgerRevision: ledger.revision,
      ledgerHash: ledger.hash,
    };
  }
  private view(record: WheelRollRecord): WheelRollView {
    const current = this.observation(record.closeOrderId, record.openOrderId, record.symbol);
    if (
      current.close.fields.accountId !== record.accountId ||
      current.open.fields.accountId !== record.accountId
    )
      throw this.ports.fail('ROLL_SOURCE_ACCOUNT', '关联订单的账户已变化，请核对原订单。', 409);
    const identityValid =
      validRollPair(current.close.fields, current.open.fields, record.accountId) &&
      sameRollIdentity(record.originalClose, current.close.fields) &&
      sameRollIdentity(record.originalOpen, current.open.fields);
    const changes: WheelRollView['changes'] = [];
    if (this.ports.hash(current.close) !== this.ports.hash(record.reviewed.close))
      changes.push('CLOSE_ORDER');
    if (this.ports.hash(current.open) !== this.ports.hash(record.reviewed.open))
      changes.push('OPEN_ORDER');
    if (current.ledgerHash !== record.reviewed.ledgerHash) changes.push('LEDGER');
    if (!identityValid) changes.push('CONTRACT_IDENTITY');
    const estimate = estimateRoll(
      current.close.fields,
      current.open.fields,
      record.closeEstimatedFeesCents,
      record.openEstimatedFeesCents,
    );
    if (!identityValid) {
      estimate.closeDebitCents = null;
      estimate.openCreditCents = null;
      estimate.netCreditCents = null;
    }
    return {
      record,
      current,
      identityValid,
      observationHash: this.ports.hash(current),
      needsRecheck: changes.length > 0,
      changes,
      progress: identityValid ? rollProgress(current.close, current.open) : 'UNRESOLVED',
      estimate,
      actualNetCreditCents: null,
      actualFeesCents: null,
      ledgerUpdated: false,
      executionAuthorized: false,
    };
  }
  list(accountId: string, human: RollHuman): WheelRollView[] {
    this.access(accountId, human);
    const result = this.ports.list(accountId).map((record) => this.view(record));
    this.access(accountId, human);
    return result;
  }
  cash(id: string, input: WheelRollCashInput, human: RollHuman): WheelRollCashReport {
    this.access(input.accountId, human);
    return this.ports.transaction(() => {
      const record = this.ports.get(id);
      if (!record || record.accountId !== input.accountId)
        throw this.ports.fail('ROLL_NOT_FOUND', '当前账户没有该滚动跟踪。', 404);
      const view = this.view(record);
      if (record.revision !== input.revision || view.observationHash !== input.observationHash)
        throw this.ports.fail('REVISION_CONFLICT', '两腿或成本已变化，请重新读取后核对。', 409);
      if (!view.identityValid)
        throw this.ports.fail('ROLL_IDENTITY_CHANGED', '关联合约或数量已变化，请核对原关联。', 409);
      const snapshot = this.ports.snapshot(input.snapshotId);
      if (
        snapshot.id !== input.snapshotId ||
        snapshot.revision !== input.snapshotRevision ||
        snapshot.accountId !== input.accountId ||
        snapshot.data.accountId !== input.accountId
      )
        throw this.ports.fail('ROLL_SNAPSHOT_MISMATCH', '固定快照的身份、账户或版本不匹配。', 409);
      const closeOrder = this.ports.order(record.closeOrderId);
      const openOrder = this.ports.order(record.openOrderId);
      const observations = this.ports.executionHistory(snapshot, [closeOrder, openOrder]);
      const inspect = (order: OrderRecord): WheelRollCashReport['close'] => {
        const leg = rollExecutionCash(order, snapshot.data.executions);
        const items = rollExecutionHistory(
          order,
          snapshot.data.executions,
          observations,
          this.ports.hash,
        );
        if (items.some((item) => item.status === 'UNRESOLVED')) {
          leg.status = 'UNRESOLVED';
          leg.grossCents = null;
          leg.feesCents = null;
          leg.netCashCents = null;
          leg.issues.push('EXECUTION_HISTORY_UNRESOLVED');
        }
        return {
          ...leg,
          history: {
            scope: 'REGISTERED_SAME_SOURCE',
            checkedAt: new Date(this.ports.now()).toISOString(),
            items,
          },
        };
      };
      const close = inspect(closeOrder);
      const open = inspect(openOrder);
      const matched = close.netCashCents !== null && open.netCashCents !== null;
      const report = WheelRollCashReportSchema.parse({
        rollId: id,
        rollRevision: record.revision,
        observationHash: view.observationHash,
        snapshot: {
          id: snapshot.id,
          revision: snapshot.revision,
          hash: this.ports.hash(snapshot),
          source: snapshot.source,
          mode: snapshot.mode,
          inputAuthority: snapshot.inputAuthority,
          asOf: snapshot.asOf,
          receivedAt: snapshot.receivedAt,
        },
        semantics: {
          priceUnit: input.priceUnit,
          commissionUnit: input.commissionUnit,
          commissionCurrency: input.commissionCurrency,
          semanticsConfirmed: input.semanticsConfirmed,
        },
        authority: 'HUMAN_DECLARED_SOURCE_SEMANTICS',
        close,
        open,
        observedFeesCents: matched
          ? (BigInt(close.feesCents!) + BigInt(open.feesCents!)).toString()
          : null,
        observedNetCashCents: matched
          ? (BigInt(close.netCashCents!) + BigInt(open.netCashCents!)).toString()
          : null,
        finalSettlementVerified: false,
        ledgerUpdated: false,
        executionAuthorized: false,
      });
      this.access(input.accountId, human);
      return report;
    });
  }
  private events(record: WheelRollRecord): void {
    for (const role of ['close', 'open'] as const)
      this.ports.audit({
        operation: 'wheel.roll.leg.observed',
        actor: 'human',
        status: 'OK',
        rollId: record.id,
        rollRevision: record.revision,
        accountId: record.accountId,
        role,
        observation: record.reviewed[role],
        ledgerHash: record.reviewed.ledgerHash,
        ledgerRevision: record.reviewed.ledgerRevision,
        posted: false,
      });
  }
  create(input: WheelRollCreate, human: RollHuman): WheelRollView {
    this.access(input.accountId, human);
    return this.ports.transaction(() => {
      const close = this.ports.order(input.closeOrderId);
      const open = this.ports.order(input.openOrderId);
      if (close.id === open.id || !validRollPair(close.fields, open.fields, input.accountId))
        throw this.ports.fail(
          'ROLL_PAIR_INVALID',
          '须关联同账户、同标的、同数量和乘数的 BUY/CLOSE 旧 Call 与 SELL/OPEN 新 Call。',
          409,
        );
      if (close.revision !== input.closeRevision || open.revision !== input.openRevision)
        throw this.ports.fail('REVISION_CONFLICT', '订单版本已变化，请重新读取两腿。', 409);
      const id = `roll_${this.ports.hash({ close: close.id, open: open.id })}`;
      const existing = this.ports.get(id);
      if (existing) {
        if (
          existing.closeEstimatedFeesCents !== input.closeEstimatedFeesCents ||
          existing.openEstimatedFeesCents !== input.openEstimatedFeesCents
        )
          throw this.ports.fail(
            'ROLL_FEES_CONFLICT',
            '已有跟踪保留原始预计费用，不能由重复请求覆盖。',
            409,
          );
        return this.view(existing);
      }
      const records = this.ports.list(input.accountId);
      if (
        records.length >= 500 ||
        records.some((row) =>
          [row.closeOrderId, row.openOrderId].some((leg) => leg === close.id || leg === open.id),
        )
      )
        throw this.ports.fail(
          'ROLL_ALREADY_LINKED',
          '订单已有关联或跟踪数量达到上限，请先核对已有记录。',
          409,
        );
      const symbol = close.fields.symbol!;
      const reviewed = this.observation(close.id, open.id, symbol);
      const at = new Date(this.ports.now()).toISOString();
      this.access(input.accountId, human);
      const record = this.ports.save(
        {
          id,
          accountId: input.accountId,
          symbol,
          closeOrderId: close.id,
          openOrderId: open.id,
          closeEstimatedFeesCents: input.closeEstimatedFeesCents,
          openEstimatedFeesCents: input.openEstimatedFeesCents,
          originalClose: close.fields,
          originalOpen: open.fields,
          reviewed,
          reviewedHash: this.ports.hash(reviewed),
          createdAt: at,
          reviewedAt: at,
        },
        0,
      );
      this.events(record);
      return this.view(record);
    });
  }
  recheck(id: string, input: WheelRollReview, human: RollHuman): WheelRollView {
    this.access(input.accountId, human);
    return this.ports.transaction(() => {
      const record = this.ports.get(id);
      if (!record || record.accountId !== input.accountId)
        throw this.ports.fail('ROLL_NOT_FOUND', '当前账户没有该滚动跟踪。', 404);
      const view = this.view(record);
      if (record.revision !== input.revision || view.observationHash !== input.observationHash)
        throw this.ports.fail('REVISION_CONFLICT', '两腿或成本已变化，请重新读取后核对。', 409);
      if (!view.identityValid)
        throw this.ports.fail(
          'ROLL_IDENTITY_CHANGED',
          '关联合约或数量已变化，不能以重新核对覆盖原关联。',
          409,
        );
      if (!view.needsRecheck) return view;
      this.access(input.accountId, human);
      const saved = this.ports.save(
        {
          ...record,
          reviewed: view.current,
          reviewedHash: view.observationHash,
          reviewedAt: new Date(this.ports.now()).toISOString(),
        },
        record.revision,
      );
      this.events(saved);
      return this.view(saved);
    });
  }
}
