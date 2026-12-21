import {
  PaperCancellationResponseSchema,
  PaperReplyIdSchema,
  PaperDeclineResponseSchema,
  PaperSubmissionResponseSchema,
} from '../../contracts/src/ibkr-paper.ts';
import type { PaperConversions } from './paper-conversion.ts';
import type { PaperAmendments } from './paper-amendment.ts';
import { budgetBlockCode } from '../../domain/src/execution-budget.ts';
import {
  HumanReleaseResultSchema,
  ReviewedLimitFieldsSchema,
  reviewDeadline,
} from '../../contracts/src/api.ts';
import {
  orderReceiptQuantities,
  receiptEvidenceMatches,
  preservesObservedFill,
} from '../../domain/src/order-receipt-quantities.ts';
import { RequestCorrelationSchema } from '../../contracts/src/run-diagnostics.ts';
import { requireWheelCollateral, wheelCollateralView } from './wheel-collateral.ts';
import { WheelCollateralBindingSchema } from '../../contracts/src/wheel-collateral.ts';
import { competingWheelVersion, verifyPutFee } from './wheel-competing-orders.ts';
import { OrderReplacements } from './order-replacement.ts';
import type { RequestCorrelation } from '../../domain/src/run-diagnostics.ts';
import {
  FrozenCoverageSchema,
  WheelOrderResourceLinksSchema,
  WheelOrderResourcesSchema,
} from '../../contracts/src/order-resources.ts';
import type { WheelOrderResources } from '../../contracts/src/order-resources.ts';
import {
  wheelOrderResources,
  requireWheelOrderResourceLinks,
} from '../../domain/src/wheel-order-resources.ts';
import type { WheelOrderResourceLink } from '../../domain/src/wheel-order-resources.ts';
import { mergeOrderFields } from '../../domain/src/order-edits.ts';
import { orderResourceState } from '../../domain/src/order-resources.ts';
import {
  CancellableReceiptSchema,
  HumanConfirmSchema,
  HumanReviewSchema,
  OrderFieldsSchema,
  OrderIdSchema,
  OrderListSchema,
  MissingOrderObservationSchema,
  UpsertOrderSchema,
  VersionedOrderSchema,
} from '../../contracts/src/orders.ts';
import {
  canRefresh,
  canReview,
  isEditable,
  legacyOrderStatus,
  orderState,
  transitionOrder,
} from '../../domain/src/order-state.ts';
import { receiptFingerprintPayload } from '../../domain/src/order-monitor.ts';
import type {
  BrokerOutcomeState,
  OrderApproval,
  OrderBody,
  OrderDependencies,
  OrderEvent,
  OrderFieldName,
  OrderFields,
  OrderRecord,
  OrderResourceReview,
  OrderState,
  PublicOrder,
} from '../../domain/src/order-state.ts';

const fieldNames: Record<OrderFieldName, string> = {
  accountId: '模拟账户',
  symbol: '标的代码',
  assetClass: '股票或期权',
  side: '买入或卖出',
  positionEffect: '开仓或平仓',
  quantity: '数量',
  type: '订单类型',
  limitPrice: '限价',
  currency: '币种',
  timeInForce: '有效期',
  session: '交易时段',
  conid: 'IBKR唯一合约',
  expiration: '到期日',
  right: 'Call或Put',
  strike: '行权价',
  multiplier: '合约乘数',
};
const requiredFields: OrderFieldName[] = [
  'accountId',
  'symbol',
  'assetClass',
  'side',
  'positionEffect',
  'quantity',
  'type',
  'limitPrice',
  'currency',
  'timeInForce',
  'session',
  'conid',
];
interface ActorContext extends RequestCorrelation {
  /** Transport correlation only; it never grants approval authority. */
  traceId?: string;
  actor?: string;
  chatId?: string;
  sourceMessage?: string;
}
type Schema<T> = {
  safeParse(
    input: unknown,
  ):
    | { success: true; data: T }
    | { success: false; error: { issues: readonly { path: readonly PropertyKey[] }[] } };
};

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function cancellationAcknowledged(response: unknown, row: OrderRecord): boolean {
  const parsed = PaperCancellationResponseSchema.safeParse(response);
  if (!parsed.success) return false;
  const { account, order_id: orderId, conid } = parsed.data;
  if (orderId !== undefined && orderId !== row.brokerOrderId) return false;
  if (account === null || conid === -1)
    return conid === -1 && account === null && orderId !== undefined;
  return (
    (account === undefined || account === row.fields.accountId) &&
    (conid === undefined || String(conid) === String(row.fields.conid))
  );
}
function checkpoint(signal?: AbortSignal, guard?: () => void): void {
  signal?.throwIfAborted();
  guard?.();
}

/** Order preparation and human capabilities share a state machine but expose separate ports. */
export class OrderApplication {
  private readonly dependencies: OrderDependencies;
  private readonly replacements: OrderReplacements;
  readonly human: {
    conversions?: PaperConversions;
    amendments?: PaperAmendments;
    planReplacement(id: string, input: unknown): PublicOrder;
    createReplacement(input: unknown): PublicOrder;
    resources(input: unknown): WheelOrderResources;
    review(input: unknown): PublicOrder & {
      confirmationToken: string;
      confirmAction: string;
      confirmationExpiresAt: string;
    };
    release(input: unknown): ReturnType<typeof HumanReleaseResultSchema.parse>;
    confirm(input: unknown, signal?: AbortSignal): Promise<PublicOrder>;
    discard(input: unknown): PublicOrder;
  };

  constructor(
    dependencies: OrderDependencies,
    amendments?: PaperAmendments,
    conversions?: PaperConversions,
  ) {
    this.dependencies = dependencies;
    this.replacements = new OrderReplacements(dependencies, (fields, chatId) => {
      const created = this.upsert({ fields }, { actor: 'human', chatId });
      return dependencies.repository.require(OrderIdSchema.parse({ id: created.id }).id);
    });
    this.human = {
      amendments,
      conversions,
      planReplacement: (id, input) => this.public(this.replacements.plan(id, input)),
      createReplacement: (input) => this.public(this.replacements.create(input)),
      resources: (input) => this.resources(input),
      review: (input) => this.review(input),
      release: (input) => this.release(input),
      confirm: (input, signal) => this.confirm(input, signal),
      discard: (input) => this.discard(input),
    };
  }

  private check(
    condition: unknown,
    code: string,
    message: string,
    status = 400,
  ): asserts condition {
    if (!condition) throw this.dependencies.createError(code, message, status);
  }
  private parse<T>(schema: Schema<T>, input: unknown, code = 'INVALID_INPUT'): T {
    const result = schema.safeParse(input);
    this.check(result.success, code, '订单参数字段或格式无效。');
    return result.data;
  }
  private transition(row: OrderRecord, event: OrderEvent): OrderState {
    const next = transitionOrder(orderState(row), event);
    this.check(next, 'INTENT_STATE', '当前订单状态不允许此操作，请刷新后核对。', 409);
    return next;
  }
  private save(
    id: string,
    body: OrderBody,
    state: OrderState,
    revision: number,
    correlation?: RequestCorrelation,
  ): OrderRecord {
    return this.dependencies.repository.save(
      id,
      { ...body, status: legacyOrderStatus(state) },
      revision,
      correlation,
    );
  }
  private public(row: OrderRecord): PublicOrder {
    const { approval: _approval, replyId: _replyId, ...safe } = row;
    return {
      ...safe,
      ...(row.replacementPlan
        ? { replacementDraftQuantity: this.replacements.remaining(row) }
        : {}),
      ...(row.lookupGap
        ? {
            reconciliation: 'NOT_FOUND_NOT_PROOF_OF_FAILURE',
            message: '当前券商会话未找到。请在 IBKR 核对原单，避免重复提交。',
          }
        : {}),
      state: orderState(row),
      requiresHumanConfirmation: true,
      mode: 'IBKR_PAPER',
      synthetic: this.dependencies.fixtureSnapshot === true,
      executionResultIsFill:
        row.receipt?.status === 'Filled' && orderReceiptQuantities(row).terminal,
    };
  }

  private collateral(
    row: OrderRecord,
    accountId: string,
  ): Pick<WheelOrderResources, 'items' | 'recheckAfter' | 'unresolved' | 'collateral'> {
    const orders = this.dependencies.repository.accountOrders(accountId);
    const resources = wheelOrderResources(row, orders);
    const collateral = wheelCollateralView(this.dependencies, row, orders, resources);
    if (collateral) return { ...resources, collateral };
    return { ...wheelOrderResources(row, orders, true), collateral: undefined };
  }
  private resources(input: unknown): WheelOrderResources {
    const { id, revision } = this.parse(VersionedOrderSchema, input);
    this.enabled();
    const row = this.dependencies.repository.require(id);
    this.check(row.revision === revision, 'VERSION_CONFLICT', '订单已变化，请刷新。', 409);
    this.check(row.fields.accountId, 'ACCOUNT_REQUIRED', '订单缺少账户。');
    this.check(
      row.fields.assetClass === 'OPTION' &&
        row.fields.side === 'SELL' &&
        row.fields.positionEffect === 'OPEN',
      'WHEEL_ORDER_REQUIRED',
      '本清单仅用于卖出开仓期权的人工核对。',
    );
    return WheelOrderResourcesSchema.parse({
      id,
      revision,
      accountId: row.fields.accountId,
      scope: 'LOCAL_ORDER_RECORDS',
      ...this.collateral(row, row.fields.accountId),
    });
  }

  private storedResourceLinks(
    wheel: Record<string, unknown> | null | undefined,
  ): WheelOrderResourceLink[] {
    return this.parse(WheelOrderResourceLinksSchema, wheel?.resourceLinks ?? []);
  }

  private accountResourceReview(row: OrderRecord): OrderResourceReview {
    const accountId = row.fields.accountId;
    this.check(accountId, 'ACCOUNT_REQUIRED', '订单缺少已核对账户。');
    const orders = this.dependencies.repository.accountOrders(accountId);
    const state = orderResourceState(accountId, row.id, orders);
    const allocation = this.dependencies.allocationVersion?.(row);
    const commitment = competingWheelVersion(
      this.dependencies,
      row,
      orders,
      new Set(state.map((item) => item.id)),
    );
    return {
      accountId,
      checkedAt: new Date(this.dependencies.now()).toISOString(),
      otherSubmittedOrders: state.length,
      version: this.dependencies.hash({
        accountId,
        state,
        ...(commitment ? { commitment } : {}),
        ...(allocation ? { allocation } : {}),
      }),
      scope: 'LOCAL_ORDER_RECORDS',
    };
  }

  enabled(): void {
    this.dependencies.ensureEnabled();
  }

  fields(input: unknown): OrderFields {
    this.check(object(input), 'INVALID_INTENT', '交易需求字段无效。');
    const normalized = { ...input };
    if (typeof normalized.symbol === 'string') normalized.symbol = normalized.symbol.toUpperCase();
    const result = OrderFieldsSchema.safeParse(normalized);
    if (!result.success) {
      const field = result.error.issues[0]?.path[0];
      const code =
        field === 'accountId'
          ? 'PAPER_ONLY'
          : field === 'symbol'
            ? 'INVALID_SYMBOL'
            : field === 'limitPrice' || field === 'strike'
              ? 'INVALID_PRICE'
              : field === 'expiration'
                ? 'INVALID_EXPIRATION'
                : 'INVALID_INTENT';
      throw this.dependencies.createError(
        code,
        '交易需求字段无效；需明确模拟账户、有效合约和正价格。',
        400,
      );
    }
    const fields = result.data;
    if (fields.assetClass === 'STOCK') {
      delete fields.expiration;
      delete fields.right;
      delete fields.strike;
      delete fields.multiplier;
    }
    return fields;
  }

  completeness(fields: OrderFields): { field: OrderFieldName; question: string }[] {
    const keys: OrderFieldName[] = [
      ...requiredFields,
      ...(fields.assetClass === 'OPTION'
        ? (['expiration', 'right', 'strike', 'multiplier'] as const)
        : []),
    ];
    return keys
      .filter((field) => fields[field] === undefined)
      .map((field) => ({ field, question: `请明确${fieldNames[field]}。` }));
  }
  get(id: string): PublicOrder {
    return this.public(this.dependencies.repository.require(this.parse(OrderIdSchema, { id }).id));
  }
  list(input: unknown = {}): PublicOrder[] {
    const { chatId } = this.parse(OrderListSchema, input);
    return this.dependencies.repository.listIds(chatId).map((id) => this.get(id));
  }
  previewEdit(input: unknown): {
    id: string;
    revision: number;
    before: OrderFields;
    after: OrderFields;
  } {
    const args = this.parse(UpsertOrderSchema, input, 'INVALID_INTENT');
    this.check(args.id && args.revision, 'INVALID_INTENT', '修改预览需要固定订单和版本。');
    const row = this.dependencies.repository.require(args.id);
    this.check(
      row.revision === args.revision && isEditable(orderState(row)),
      'INTENT_STATE',
      '需求版本已改变或不能修改。',
      409,
    );
    return {
      id: row.id,
      revision: row.revision,
      before: { ...row.fields },
      after: this.fields(mergeOrderFields(row.fields, this.fields(args.fields), args.clear)),
    };
  }
  upsert(input: unknown, context: ActorContext = {}): PublicOrder {
    const args = this.parse(UpsertOrderSchema, input, 'INVALID_INTENT');
    const row = args.id ? this.dependencies.repository.require(args.id) : null;
    if (row) {
      this.check(
        row.revision === args.revision && isEditable(orderState(row)),
        'INTENT_STATE',
        '需求版本已改变或已提交；已提交订单不能当草稿改写。',
        409,
      );
      if (context.chatId)
        this.check(
          row.chatId === context.chatId,
          'CHAT_MISMATCH',
          '此交易需求不属于当前会话。',
          403,
        );
    }
    const fields = this.fields(
      mergeOrderFields(row?.fields ?? {}, this.fields(args.fields), args.clear),
    );
    if (row) this.replacements.validate({ ...row, fields });
    const missing = this.completeness(fields);
    const state = row
      ? this.transition(row, { type: 'EDIT', complete: !missing.length })
      : ({ kind: missing.length ? 'NEEDS_INPUT' : 'READY' } as const);
    const body: OrderBody = {
      ...(row?.replacementOrigin ? { replacementOrigin: row.replacementOrigin } : {}),
      fields,
      ...(row
        ? {
            lastEdit: {
              fromRevision: row.revision,
              at: new Date(this.dependencies.now()).toISOString(),
              before: { ...row.fields },
              after: { ...fields },
            },
          }
        : {}),
      missing,
      status: legacyOrderStatus(state),
      chatId: row?.chatId ?? context.chatId ?? null,
      sources: [
        ...(row?.sources ?? []),
        {
          actor: context.actor ?? 'human',
          message: context.sourceMessage ?? null,
          at: new Date(this.dependencies.now()).toISOString(),
        },
      ].slice(-50),
      clientOrderId: this.dependencies.createClientId(),
      approval: null,
      preview: null,
      receipt: null,
    };
    return this.public(
      this.save(
        args.id ?? this.dependencies.createId(),
        body,
        state,
        row?.revision ?? 0,
        RequestCorrelationSchema.parse({ traceId: context.traceId, taskId: context.taskId }),
      ),
    );
  }
  async prepare(input: unknown, signal?: AbortSignal, guard?: () => void): Promise<PublicOrder> {
    checkpoint(signal, guard);
    const { id, revision } = this.parse(VersionedOrderSchema, input);
    this.enabled();
    const row = this.dependencies.repository.require(id);
    this.check(row.revision === revision, 'INTENT_STATE', '需求已改变或已提交。', 409);
    const next = this.transition(row, { type: 'PREVIEW' });
    this.replacements.validate(row);
    this.check(
      this.completeness(row.fields).length === 0,
      'INTENT_INCOMPLETE',
      '请先补齐所列订单参数。',
    );
    this.activeContract(row.fields);
    this.checkUnresolvedOriginal(row);
    const preview = await this.dependencies.gateway.preview(row.fields, row.clientOrderId, signal);
    checkpoint(signal, guard);
    this.replacements.validate(row);
    this.checkUnresolvedOriginal(row);
    const expiresAt = new Date(
      this.dependencies.now() + this.dependencies.previewTtlMs(),
    ).toISOString();
    return this.public(
      this.save(
        id,
        {
          ...row,
          preview,
          previewHash: this.previewHash({ ...row, preview, expiresAt }),
          expiresAt,
          approval: null,
        },
        next,
        revision,
      ),
    );
  }
  activeContract(fields: OrderFields): void {
    if (fields.assetClass === 'OPTION')
      this.check(
        fields.expiration && Date.parse(fields.expiration) > this.dependencies.now(),
        'CONTRACT_EXPIRED',
        '期权已过本系统保守截止时刻（到期日UTC零时），请核对。',
        409,
      );
  }
  // A temporary gap in the broker's order list cannot clear a known inactive original.
  private checkUnresolvedOriginal(row: OrderRecord): void {
    const { accountId, conid } = row.fields;
    if (!accountId || !conid) return;
    this.check(
      !this.dependencies.repository
        .accountOrders(accountId)
        .some(
          (prior) =>
            prior.id !== row.id &&
            prior.fields.accountId === accountId &&
            prior.fields.conid === conid &&
            (prior.receipt?.status === 'Inactive' ||
              !!prior.lookupGap ||
              !receiptEvidenceMatches(prior)),
        ),
      'POSITION_ORDER_CONFLICT',
      '同一账户和合约存在未激活或待核实的原单，请先查单。',
      409,
    );
  }
  private previewHash({ id, clientOrderId, fields, preview, expiresAt }: OrderRecord): string {
    return this.dependencies.hash({ id, clientOrderId, fields, preview, expiresAt });
  }
  fresh(row: OrderRecord): number {
    this.replacements.validate(row);
    this.checkUnresolvedOriginal(row);
    this.check(
      row.preview &&
        row.expiresAt &&
        Date.parse(row.expiresAt) > this.dependencies.now() &&
        ReviewedLimitFieldsSchema.safeParse(row.fields).success &&
        row.previewHash === this.previewHash(row),
      'PREVIEW_EXPIRED',
      '预览已过期或条款已变化，请重新预览并核对。',
      409,
    );
    this.activeContract(row.fields);
    return reviewDeadline(row.expiresAt, row.fields);
  }
  wheel(
    row: OrderRecord,
    input?: Record<string, unknown>,
    resourceLinks: readonly WheelOrderResourceLink[] = [],
  ): Record<string, unknown> | null {
    const fields = row.fields;
    if (
      fields.assetClass !== 'OPTION' ||
      fields.side !== 'SELL' ||
      fields.positionEffect !== 'OPEN'
    )
      return null;
    this.check(
      input,
      'WHEEL_EVIDENCE_REQUIRED',
      '卖出开仓期权需要本人填写已核对的Wheel证据，模型不能替人确认。',
      409,
    );
    this.check(
      input.strategy === (fields.right === 'CALL' ? 'CC' : 'CSP') &&
        input.symbol === fields.symbol &&
        input.currency === fields.currency &&
        Array.isArray(input.candidates) &&
        input.candidates.length === 1,
      'WHEEL_ORDER_MISMATCH',
      'Wheel检查必须对应当前这一笔订单。',
    );
    const candidate: unknown = input.candidates[0];
    this.check(
      object(candidate) &&
        candidate.strategy === input.strategy &&
        candidate.symbol === fields.symbol &&
        candidate.currency === fields.currency &&
        candidate.contracts === fields.quantity &&
        candidate.multiplier === fields.multiplier &&
        Number(candidate.strike) === Number(fields.strike),
      'WHEEL_ORDER_MISMATCH',
      'Wheel候选与订单不一致。',
    );
    const { snapshotBinding, ...calculation } = input;
    const evaluatedInput = {
      ...calculation,
      dataQuality: {
        ...(object(input.dataQuality) ? input.dataQuality : {}),
        checkedAt: new Date(this.dependencies.now()).toISOString(),
      },
    };
    const result = this.dependencies.analyzeWheel(evaluatedInput);
    this.check(
      result.decision === 'ALLOW',
      'WHEEL_BLOCKED',
      'Wheel硬约束未全部通过，请处理阻断或未决项。',
      409,
    );
    this.check(fields.accountId, 'ACCOUNT_REQUIRED', '订单缺少账户。');
    const resources = this.collateral(row, fields.accountId);
    requireWheelCollateral(
      resources.collateral ?? null,
      snapshotBinding,
      evaluatedInput,
      resourceLinks,
    );
    requireWheelOrderResourceLinks(resources, evaluatedInput, resourceLinks);
    if (fields.right === 'PUT') {
      verifyPutFee(
        row,
        input.estimatedFees,
        this.dependencies.repository.accountOrders(fields.accountId),
        new Set(resources.items.filter((item) => item.kind === 'CSP').map((item) => item.orderId)),
      );
    }
    return {
      resourceLinks: [...resourceLinks],
      input:
        snapshotBinding === undefined ? evaluatedInput : { ...evaluatedInput, snapshotBinding },
      result,
      authority: 'HUMAN_RECONCILED_INPUT',
      checkedAt: new Date(this.dependencies.now()).toISOString(),
    };
  }

  private review(input: unknown): PublicOrder & {
    confirmationToken: string;
    confirmAction: string;
    confirmationExpiresAt: string;
  } {
    const { id, revision, action, wheelEvidence, resourceLinks } = this.parse(
      HumanReviewSchema,
      input,
    );
    this.enabled();
    const row = this.dependencies.repository.require(id);
    this.check(row.revision === revision, 'VERSION_CONFLICT', '订单已变化，请刷新。', 409);
    this.check(
      !row.lookupGap && canReview(orderState(row), action),
      'INTENT_STATE',
      '当前状态不能核对这个人工动作。',
      409,
    );
    if (action === 'REPLY' || action === 'DECLINE')
      this.check(
        PaperReplyIdSchema.safeParse(row.replyId).success &&
          row.warnings?.some((text) => text.trim()),
        'INTENT_STATE',
        '缺少可核对的券商警告或回复标识。',
        409,
      );
    const previewDeadline = action === 'SUBMIT' || action === 'REPLY' ? this.fresh(row) : Infinity;
    let wheel: Record<string, unknown> | null = null;
    if (action === 'SUBMIT') {
      wheel = this.wheel(row, wheelEvidence, resourceLinks);
    }
    if (action === 'REPLY') {
      wheel = this.wheel(
        row,
        object(row.wheel?.input) ? row.wheel.input : undefined,
        this.storedResourceLinks(row.wheel),
      );
    }
    if (action === 'CANCEL') this.canCancel(row);
    const budgetAssessment =
      action === 'SUBMIT' || action === 'REPLY'
        ? (this.dependencies.budget?.assess(row) ?? null)
        : null;
    this.check(
      !budgetAssessment || budgetAssessment.decision === 'ALLOW',
      budgetBlockCode(budgetAssessment),
      `账户额度阻止提交：${budgetAssessment?.reasons.join('、') ?? ''}。`,
      409,
    );
    const confirmationToken = this.dependencies.createToken();
    const accountResourceReview =
      action === 'SUBMIT' || action === 'REPLY' ? this.accountResourceReview(row) : null;
    const frozenCoverage = wheel?.result
      ? this.parse(FrozenCoverageSchema, wheel.result)
      : undefined;
    const boundSnapshot = object(wheel?.input) ? wheel.input.snapshotBinding : undefined;
    const approval: OrderApproval = {
      ...(accountResourceReview ? { accountResourceVersion: accountResourceReview.version } : {}),
      tokenHash: this.dependencies.hash(confirmationToken),
      budgetPolicyRevision: budgetAssessment?.policyRevision ?? null,
      ...(budgetAssessment?.protection
        ? { protectionVersion: budgetAssessment.protection.fingerprint }
        : {}),
      action,
      expiresAt: Math.min(this.dependencies.now() + 120000, previewDeadline),
      previewHash: row.previewHash,
      wheel: wheel ?? row.wheel ?? null,
    };
    approval.termsHash = this.termsHash(row, approval, revision + 1);
    const next = this.save(
      id,
      {
        ...row,
        approval,
        budgetAssessment,
        accountResourceReview:
          accountResourceReview && boundSnapshot !== undefined
            ? {
                ...accountResourceReview,
                snapshot: WheelCollateralBindingSchema.parse(boundSnapshot),
              }
            : accountResourceReview,
      },
      this.transition(row, { type: 'REVIEW', action }),
      revision,
    );
    return {
      ...this.public(next),
      ...(frozenCoverage ? { wheelCoverage: frozenCoverage } : {}),
      confirmationToken,
      confirmAction: action,
      confirmationExpiresAt: new Date(approval.expiresAt).toISOString(),
    };
  }
  /** Release only the exact frozen review. Never request cancellation or free an active commitment. */
  private release(input: unknown): ReturnType<typeof HumanReleaseResultSchema.parse> {
    const { id, revision, confirmationToken } = this.parse(HumanConfirmSchema, input);
    return this.dependencies.repository.transaction(() => {
      const row = this.dependencies.repository.require(id);
      this.check(
        row.revision === revision &&
          row.approval &&
          row.approval.tokenHash === this.dependencies.hash(confirmationToken),
        'CONFIRMATION_REQUIRED',
        '本次确认已失效，请刷新当前订单。',
        403,
      );
      const restored = this.transition(row, { type: 'RELEASE_REVIEW' });
      const saved = this.dependencies.repository.save(
        id,
        { ...row, approval: null, status: legacyOrderStatus(restored) },
        revision,
        undefined,
        'RELEASE_REVIEW',
      );
      this.check(
        saved.id === id &&
          saved.revision === revision + 1 &&
          !saved.approval &&
          saved.status === row.status,
        'INVALID_REVIEW_RELEASE',
        '未能核对退出确认后的订单状态。',
        409,
      );
      return HumanReleaseResultSchema.parse({
        id,
        revision: saved.revision,
        reviewReleased: true,
        orderSubmitted: false,
      });
    });
  }
  // Bind the action and its actual target, including a single specific broker warning.
  private termsHash(row: OrderRecord, approval: OrderApproval, revision: number): string {
    return this.dependencies.hash({
      revision,
      status: row.status,
      terms: this.previewHash(row),
      brokerOrderId: row.brokerOrderId,
      replyId: row.replyId,
      warnings: row.warnings,
      receipt: row.receipt,
      amendment: row.amendment,
      replacementOrigin: row.replacementOrigin,
      replacementPlan: row.replacementPlan,
      action: approval.action,
      tokenHash: approval.tokenHash,
      expiresAt: approval.expiresAt,
      previewHash: approval.previewHash,
      accountResourceVersion: approval.accountResourceVersion,
      protectionVersion: approval.protectionVersion,
      budgetPolicyRevision: approval.budgetPolicyRevision,
      wheel: approval.wheel,
    });
  }
  private reviewedResources(row: OrderRecord, approval: OrderApproval): OrderApproval['wheel'] {
    const current = this.accountResourceReview(row);
    this.check(
      approval.accountResourceVersion === current.version,
      'ACCOUNT_RESOURCES_CHANGED',
      '核对后账户订单或成交状态已变化；原确认卡不能继续使用。请刷新账户、股份/现金与全部义务，再重新核对。',
      409,
    );
    return this.wheel(
      row,
      object(approval.wheel?.input) ? approval.wheel.input : undefined,
      this.storedResourceLinks(approval.wheel),
    );
  }
  private canCancel(row: OrderRecord): void {
    this.check(
      row.amendment?.stage !== 'SUBMITTING' && row.amendment?.stage !== 'AWAITING_REPLY',
      'AMENDMENT_PENDING',
      '先核对同一订单尚未解决的改单。',
      409,
    );
    this.check(
      row.brokerOrderId && CancellableReceiptSchema.safeParse(row.receipt).success,
      'INTENT_STATE',
      '当前状态不可请求撤单。',
      409,
    );
  }
  private requireApproval(row: OrderRecord, revision: number, token: string): OrderApproval {
    const approval = row.approval;
    this.check(
      row.revision === revision &&
        approval &&
        approval.tokenHash === this.dependencies.hash(token) &&
        approval.expiresAt > this.dependencies.now() &&
        approval.previewHash === row.previewHash &&
        !row.lookupGap &&
        canReview(orderState(row), approval.action) &&
        approval.termsHash,
      'CONFIRMATION_REQUIRED',
      '确认凭证无效、过期或订单已改变，请重新核对。',
      403,
    );
    if (approval.action === 'CANCEL') this.canCancel(row);
    if (approval.termsHash !== this.termsHash(row, approval, revision)) {
      // Keep the specific local account or Wheel diagnosis, but never proceed on a mismatch.
      if (approval.action === 'SUBMIT' || approval.action === 'REPLY')
        this.reviewedResources(row, approval);
      throw this.dependencies.createError(
        'CONFIRMATION_REQUIRED',
        '冻结条款已变化，请重新核对。',
        403,
      );
    }
    return approval;
  }
  private reserve(id: string, revision: number, token: string): OrderRecord {
    return this.dependencies.repository.transaction(() => {
      const row = this.dependencies.repository.require(id);
      const approval = this.requireApproval(row, revision, token);
      this.check(
        this.dependencies.repository.pendingExcept(id).length === 0,
        'BROKER_PENDING',
        '前一笔订单尚有警告或结果未知，请先核对，禁止继续提交。',
        409,
      );
      const budgetAssessment =
        approval.action === 'SUBMIT' || approval.action === 'REPLY'
          ? (this.dependencies.budget?.require(row, approval.budgetPolicyRevision) ?? null)
          : null;
      if (approval.action === 'SUBMIT' || approval.action === 'REPLY') {
        this.check(
          approval.protectionVersion === budgetAssessment?.protection?.fingerprint,
          'BUDGET_EVIDENCE_CHANGED',
          '账户保护依据已变化，请重新核对并确认。',
          409,
        );
        this.fresh(row);
      }
      const refreshedWheel =
        approval.action === 'SUBMIT' || approval.action === 'REPLY'
          ? this.reviewedResources(row, approval)
          : approval.wheel;
      this.check(
        approval.expiresAt > this.dependencies.now(),
        'CONFIRMATION_REQUIRED',
        '确认已过期，请重新核对。',
        403,
      );
      const next = this.transition(row, { type: 'RESERVE' });
      return this.save(
        id,
        {
          ...row,
          pendingAction: approval.action,
          ...(budgetAssessment
            ? {
                budgetAssessment,
                budgetCommitment: budgetAssessment.commitment,
                budgetSubmittedAt:
                  row.budgetSubmittedAt ??
                  row.submissionStartedAt ??
                  new Date(this.dependencies.now()).toISOString(),
              }
            : {}),
          approval: null,
          wheel: refreshedWheel,
          submissionStartedAt: new Date(this.dependencies.now()).toISOString(),
        },
        next,
        revision,
      );
    });
  }
  private async confirm(input: unknown, signal?: AbortSignal): Promise<PublicOrder> {
    const args = this.parse(HumanConfirmSchema, input);
    this.enabled();
    let row = this.dependencies.repository.require(args.id);
    const approval = this.requireApproval(row, args.revision, args.confirmationToken);
    this.check(row.fields.accountId, 'ACCOUNT_REQUIRED', '订单缺少已核对账户。');
    await this.dependencies.gateway.session(row.fields.accountId, signal);
    if (approval.action === 'SUBMIT')
      await this.dependencies.gateway.positionEffect(row.fields, signal);
    checkpoint(signal);
    row = this.reserve(args.id, args.revision, args.confirmationToken);
    try {
      let response: unknown;
      switch (row.pendingAction) {
        case 'SUBMIT':
          response = await this.dependencies.gateway.submit(row.fields, row.clientOrderId, signal);
          break;
        case 'CANCEL':
          this.check(
            row.fields.accountId && row.brokerOrderId,
            'INTENT_STATE',
            '撤单缺少确定的券商订单标识。',
            409,
          );
          response = await this.dependencies.gateway.cancel(
            row.fields.accountId,
            row.brokerOrderId,
            signal,
          );
          break;
        case 'REPLY':
        case 'DECLINE':
          this.check(row.replyId, 'INTENT_STATE', '缺少待回复的券商警告标识。', 409);
          response = await this.dependencies.gateway.reply(
            row.replyId,
            row.pendingAction === 'REPLY',
            signal,
          );
          break;
        default:
          throw this.dependencies.createError('INTENT_STATE', '没有已保留的人工动作。', 409);
      }
      const result = this.classify(response, row);
      return this.public(
        this.save(
          row.id,
          { ...row, ...result.changes, pendingAction: null },
          this.transition(row, { type: 'BROKER_RESPONSE', state: result.state }),
          row.revision,
        ),
      );
    } catch {
      return this.public(
        this.save(
          row.id,
          {
            ...row,
            approval: null,
            lastError:
              row.pendingAction === 'CANCEL'
                ? '撤单结果未核实，原委托可能仍然有效。请先只读查单或到 IBKR 核对，禁止自动重发。'
                : '请求可能已送达券商；禁止自动重发，请刷新查单或到IBKR核对。',
          },
          this.transition(row, { type: 'SUBMISSION_UNCERTAIN' }),
          row.revision,
        ),
      );
    }
  }
  classify(
    response: unknown,
    row: OrderRecord,
  ): { state: BrokerOutcomeState; changes: Record<string, unknown> } {
    if (row.pendingAction === 'CANCEL') {
      // A failed cancellation describes the request only. Keep the original order and exposure.
      // The caller records UNKNOWN on ambiguous outcomes and allows a read-only reconciliation.
      this.check(
        cancellationAcknowledged(response, row),
        'IBKR_CANCEL_UNCONFIRMED',
        '未能核实撤单请求，原单可能仍在工作。请先查单。',
        409,
      );
      return {
        state: { kind: 'CANCEL_PENDING' },
        changes: { receipt: { ...row.receipt, cancellationRequested: true } },
      };
    }
    if (row.pendingAction === 'DECLINE') {
      // An order ID, a stale warning or an error cannot establish a successful decline.
      this.check(
        PaperDeclineResponseSchema.safeParse(response).success,
        'IBKR_SCHEMA',
        '无法核实拒绝警告的结果，请先查单。',
      );
      return {
        state: { kind: 'DECLINED' },
        changes: { receipt: { warningDeclined: true }, replyId: null, warnings: [] },
      };
    }
    const parsed = PaperSubmissionResponseSchema.safeParse(response);
    this.check(parsed.success, 'IBKR_SCHEMA', '无法核实单笔委托的券商响应，请先查单。');
    const entry = parsed.data;
    if ('error' in entry) {
      // A reply can fail after the initial request reached the broker.
      this.check(row.pendingAction === 'SUBMIT', 'IBKR_SCHEMA', '券商警告回复结果不明，请先查单。');
      return {
        state: { kind: 'REJECTED' },
        changes: { receipt: { error: entry.error } },
      };
    }
    this.check(
      [entry.account, entry.acct, entry.acctId, entry.accountId].every(
        (id) => id === undefined || id === row.fields.accountId,
      ) &&
        [entry.local_order_id, entry.order_ref, entry.cOID].every(
          (ref) => ref === undefined || ref === row.clientOrderId,
        ) &&
        (entry.conid === undefined || Number(entry.conid) === row.fields.conid),
      'IBKR_RECONCILIATION',
      '券商响应与原委托身份不符，请核对原单。',
    );
    if ('id' in entry) {
      this.check(entry.id !== row.replyId, 'IBKR_SCHEMA', '券商返回同一个警告编号，请先核实结果。');
      return {
        state: { kind: 'AWAITING_BROKER_REPLY' },
        changes: { replyId: entry.id, warnings: entry.message, receipt: null },
      };
    }
    return {
      state: { kind: 'ACKNOWLEDGED' },
      changes: {
        brokerOrderId: entry.order_id,
        replyId: null,
        warnings: [entry.warning_message, entry.text].filter((s): s is string => s !== undefined),
        receipt: { orderId: entry.order_id, status: entry.order_status },
      },
    };
  }
  async refresh(
    input: unknown,
    signal?: AbortSignal,
    guard?: () => void,
    correlation?: RequestCorrelation,
  ): Promise<PublicOrder> {
    const diagnostics = RequestCorrelationSchema.parse(correlation ?? {});
    checkpoint(signal, guard);
    const { id } = this.parse(OrderIdSchema, input);
    this.enabled();
    const row = this.dependencies.repository.require(id);
    const state = orderState(row);
    this.check(
      row.amendment?.stage !== 'SUBMITTING' ||
        this.dependencies.now() - Date.parse(row.amendment.updatedAt) >= 60000,
      'BROKER_BUSY',
      '改单还在处理中，请稍后核对。',
      409,
    );
    this.check(
      state.kind !== 'SUBMITTING' ||
        (row.submissionStartedAt &&
          this.dependencies.now() - Date.parse(row.submissionStartedAt) > 30000),
      'BROKER_BUSY',
      '提交仍在进行，请稍后查单。',
      409,
    );
    this.check(canRefresh(state), 'INTENT_STATE', '该状态尚无可查的已提交订单。', 409);
    const lookup = await this.dependencies.gateway.find(
      row.fields,
      row.clientOrderId,
      row.brokerOrderId,
      signal,
    );
    checkpoint(signal, guard);
    if (!lookup || 'lookupMiss' in lookup) {
      const gap = MissingOrderObservationSchema.safeParse(
        lookup ?? { lookupMiss: { kind: 'NOT_REQUESTED' } },
      );
      this.check(gap.success, 'IBKR_RECONCILIATION', '原单查回结果无效。', 502);
      const detail = gap.data.lookupMiss;
      const effective = state.kind === 'AWAITING_HUMAN' ? state.previous : state;
      let saved = row;
      // Preserve the record and any observed fills. Invalidate an older human card.
      // Do not create a stream of duplicate local revisions for an unchanged lookup.
      if (
        row.brokerOrderId &&
        ['ACKNOWLEDGED', 'PARTIALLY_FILLED', 'INACTIVE', 'UNMATCHED', 'CANCEL_PENDING'].includes(
          effective.kind,
        ) &&
        (row.approval ||
          !row.lookupGap ||
          this.dependencies.hash(row.lookupGap.detail) !== this.dependencies.hash(detail))
      ) {
        saved = this.dependencies.repository.save(
          id,
          {
            ...row,
            approval: null,
            lookupGap: {
              since: row.lookupGap?.since ?? new Date(this.dependencies.now()).toISOString(),
              detail,
            },
          },
          row.revision,
          diagnostics,
        );
      }
      return {
        ...this.public(saved),
        reconciliation: 'NOT_FOUND_NOT_PROOF_OF_FAILURE',
        message: '当前券商会话未找到。请在 IBKR 核对原单，避免重复提交。',
      };
    }
    const receipt = lookup;
    this.check(
      typeof receipt.orderId === 'string' && receipt.orderId.trim().length > 0,
      'IBKR_RECONCILIATION',
      '回执缺少明确订单编号。',
      502,
    );
    this.check(
      row.brokerOrderId === undefined || row.brokerOrderId === receipt.orderId,
      'ORDER_RECEIPT_IDENTITY',
      '回执订单编号与原单不一致；保留原记录，请核对券商来源。',
      502,
    );
    this.check(
      orderReceiptQuantities({
        fields: row.fields,
        clientOrderId: row.clientOrderId,
        brokerOrderId: receipt.orderId,
        receipt,
      }).consistent,
      'ORDER_OBSERVATION_INVALID',
      '订单回执数量缺失或矛盾；保留原记录，不能确认终态。',
      502,
    );
    this.check(
      preservesObservedFill(row, receipt),
      'ORDER_FILL_REGRESSION',
      '回执累计成交量减少或丢失；保留已知成交与占用，请人工核对更正来源。',
      502,
    );
    if (row.lookupGap)
      this.check(
        receipt.snapshot === true &&
          receipt.filledQuantity != null &&
          receipt.remainingQuantity != null,
        'INTENT_STATE',
        '须先取得完整的同单回执。',
        409,
      );
    const next = this.transition(row, {
      type: 'OBSERVE',
      receipt,
      quantity: row.fields.quantity,
      assetClass: row.fields.assetClass,
    });
    if (
      !row.lookupGap &&
      row.status === legacyOrderStatus(next) &&
      row.brokerOrderId === receipt.orderId &&
      orderReceiptQuantities(row).consistent &&
      receiptFingerprintPayload(row.receipt) === receiptFingerprintPayload(receipt)
    )
      return this.public(row);
    return this.public(
      this.save(
        id,
        {
          ...row,
          ...(row.lookupGap ? { lookupGap: undefined } : {}),
          brokerOrderId: receipt.orderId,
          receipt,
          approval: null,
          pendingAction: null,
          lastError: null,
        },
        next,
        row.revision,
        diagnostics,
      ),
    );
  }
  private discard(input: unknown): PublicOrder {
    const { id, revision } = this.parse(VersionedOrderSchema, input);
    const row = this.dependencies.repository.require(id);
    this.check(row.revision === revision, 'INTENT_STATE', '仅可放弃当前版本未提交需求。', 409);
    return this.public(
      this.save(
        id,
        { ...row, approval: null },
        this.transition(row, { type: 'DISCARD' }),
        revision,
      ),
    );
  }
}
