import {
  CancellableReceiptSchema,
  ReplacementPlanRequestSchema,
  OrderIdSchema,
  VersionedOrderSchema,
} from '../../contracts/src/orders.ts';
import {
  cancelledFilledQuantity,
  sameReplacementInstrument,
} from '../../domain/src/order-replacement.ts';
import { openAmendment } from '../../domain/src/paper-amendment.ts';
import { orderState } from '../../domain/src/order-state.ts';
import type { OrderDependencies, OrderFields, OrderRecord } from '../../domain/src/order-state.ts';

/** Human-only coordination. Both external writes still use their existing independent approvals. */
export class OrderReplacements {
  private readonly dependencies: OrderDependencies;
  private readonly createDraft: (fields: OrderFields, chatId?: string) => OrderRecord;
  constructor(
    dependencies: OrderDependencies,
    createDraft: (fields: OrderFields, chatId?: string) => OrderRecord,
  ) {
    this.dependencies = dependencies;
    this.createDraft = createDraft;
  }
  private require(condition: unknown, message: string): asserts condition {
    if (!condition) throw this.dependencies.createError('REPLACEMENT_CONFLICT', message, 409);
  }
  plan(idInput: unknown, input: unknown): OrderRecord {
    const id = OrderIdSchema.parse({ id: idInput }).id;
    const args = ReplacementPlanRequestSchema.parse(input);
    this.dependencies.ensureEnabled();
    const { repository, hash } = this.dependencies;
    return repository.transaction(() => {
      const row = repository.require(id);
      this.validate(row);
      this.require(
        row.revision === args.revision &&
          !row.approval &&
          !openAmendment(row.amendment) &&
          ['ACKNOWLEDGED', 'PARTIALLY_FILLED'].includes(orderState(row).kind) &&
          CancellableReceiptSchema.safeParse(row.receipt).success &&
          row.brokerOrderId,
        '原单必须为当前未待确认的工作订单，请先刷新。',
      );
      this.require(
        !row.replacementPlan?.replacementOrderId,
        '此原单已生成替代草案，不能再次生成。',
      );
      return repository.save(
        id,
        {
          ...row,
          replacementPlan: {
            id: this.dependencies.createId(),
            sourceFieldsHash: hash(row.fields),
            targetTotalQuantity: args.targetTotalQuantity,
            limitPrice: args.limitPrice,
            createdAt: new Date(this.dependencies.now()).toISOString(),
            replacementOrderId: null,
          },
        },
        row.revision,
      );
    });
  }
  // This is an indication for the desktop. Creating the draft rechecks the entire chain in a transaction.
  remaining(row: OrderRecord): number | null {
    const plan = row.replacementPlan;
    if (
      !plan ||
      plan.replacementOrderId ||
      row.approval ||
      row.pendingAction ||
      openAmendment(row.amendment) ||
      plan.sourceFieldsHash !== this.dependencies.hash(row.fields)
    )
      return null;
    const filled = cancelledFilledQuantity(row);
    return filled !== null && plan.targetTotalQuantity > filled
      ? plan.targetTotalQuantity - filled
      : null;
  }
  create(input: unknown): OrderRecord {
    const { id, revision } = VersionedOrderSchema.parse(input);
    this.dependencies.ensureEnabled();
    const { repository, hash } = this.dependencies;
    return repository.transaction(() => {
      const source = repository.require(id);
      this.validate(source);
      this.require(source.revision === revision, '原单已变化，请刷新撤单结果。');
      const plan = source.replacementPlan;
      this.require(
        plan && plan.sourceFieldsHash === hash(source.fields),
        '缺少与原单字段一致的替代计划。',
      );
      if (plan.replacementOrderId) return repository.require(plan.replacementOrderId);
      const filled = cancelledFilledQuantity(source);
      this.require(
        filled !== null &&
          !source.approval &&
          !source.pendingAction &&
          !openAmendment(source.amendment),
        '尚无数量完整的最终撤单快照；不得提前生成替代订单。',
      );
      const quantity = plan.targetTotalQuantity - filled;
      this.require(quantity > 0, '最终已成交量已达到目标总量，无需替代；本操作不会反向交易。');
      const draft = this.createDraft(
        { ...source.fields, quantity, limitPrice: plan.limitPrice },
        source.chatId ?? undefined,
      );
      const replacement = repository.save(
        draft.id,
        {
          ...draft,
          replacementOrigin: {
            sourceOrderId: source.id,
            sourceRevision: source.revision + 1,
            sourceFieldsHash: hash(source.fields),
            sourceReceiptHash: hash(source.receipt),
            sourceClientOrderId: source.clientOrderId,
            sourceBrokerOrderId: source.brokerOrderId!,
            planId: plan.id,
            targetTotalQuantity: plan.targetTotalQuantity,
            filledQuantity: filled,
          },
        },
        draft.revision,
      );
      repository.save(
        source.id,
        { ...source, replacementPlan: { ...plan, replacementOrderId: draft.id } },
        source.revision,
      );
      return replacement;
    });
  }
  validate(row: OrderRecord, visited: Set<string> = new Set()): void {
    const origin = row.replacementOrigin;
    if (!origin) return;
    this.require(
      !visited.has(row.id) && visited.size < 100,
      '替代来源链循环或超过核对上限，请人工核对。',
    );
    visited.add(row.id);
    const source = this.dependencies.repository.require(origin.sourceOrderId);
    this.validate(source, visited);
    const hash = this.dependencies.hash;
    this.require(
      source.revision === origin.sourceRevision &&
        source.clientOrderId === origin.sourceClientOrderId &&
        source.brokerOrderId === origin.sourceBrokerOrderId &&
        hash(source.fields) === origin.sourceFieldsHash &&
        hash(source.receipt) === origin.sourceReceiptHash &&
        source.replacementPlan?.id === origin.planId &&
        source.replacementPlan.replacementOrderId === row.id &&
        source.replacementPlan.targetTotalQuantity === origin.targetTotalQuantity &&
        cancelledFilledQuantity(source) === origin.filledQuantity &&
        row.fields.quantity === origin.targetTotalQuantity - origin.filledQuantity &&
        sameReplacementInstrument(source.fields, row.fields),
      '原单、最终成交量或替代字段已变化；旧替代草案与确认依据失效，请重新核对。',
    );
  }
}
