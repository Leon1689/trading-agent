import {
  OrderStudyCreateSchema,
  OrderStudyCheckSchema,
  OrderStudyListInputSchema,
  OrderStudyCancelSchema,
  OrderStudyReceiptSchema,
  OrderStudyViewSchema,
  OrderStudyRecordSchema,
  OrderStudyPageSchema,
  type OrderStudyPage,
  type OrderStudyView,
  type OrderStudyRecord,
} from '../../contracts/src/order-study.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { studyOutcome } from '../../domain/src/order-study.ts';
import { paperUnavailable } from './integration-capabilities.ts';

type Receipt = ReturnType<typeof OrderStudyReceiptSchema.parse>;
interface StudyContext {
  actor: string;
  signal: AbortSignal;
}
export interface OrderStudyPorts {
  now(): number;
  digest(value: unknown): string;
  transaction<T>(work: () => T): T;
  configured(): boolean;
  listed(accountId: string): boolean;
  load(id: string): unknown;
  list(accountId: string, offset: number): string[];
  put(record: OrderStudyRecord): unknown;
  receipt(key: string): unknown;
  remember(key: string, value: Receipt): void;
}
interface OrderStudies {
  query(raw: unknown, context: StudyContext): OrderStudyPage;
  create(raw: unknown, context: StudyContext): OrderStudyView;
  check(raw: unknown, context: StudyContext): OrderStudyView;
  cancel(raw: unknown, context: StudyContext): OrderStudyView;
}
function requireStudy(
  condition: unknown,
  code = 'STUDY_EVIDENCE_INVALID',
  message = '规则证据缺失或不一致，请停止核对。',
  status = 409,
): asserts condition {
  if (!condition) throw new TradingError(code, message, status);
}
function parse<T>(result: { success: true; data: T } | { success: false }): T {
  requireStudy(result.success, 'INVALID_STUDY', '请核对规则、合约、有效期和整批报价。', 400);
  return result.data;
}
function guard(input: { allowedScopes: string[] }, context: StudyContext, write = true): void {
  context.signal.throwIfAborted();
  requireStudy(
    context.actor === 'human' &&
      ['portfolio', 'compute', 'trade', ...(write ? ['researchWrite'] : [])].every((s) =>
        input.allowedScopes.includes(s),
      ),
    'PERMISSION_DENIED',
    '需要本人允许私人资料、计算和拟单。保存、核对及终止还需要研究写入。',
    403,
  );
}
function scope(ports: OrderStudyPorts, record: OrderStudyRecord): OrderStudyView['capability'] {
  const k = record.spec.rule.kind;
  const configured = ports.configured();
  const accountListed = ports.listed(record.spec.accountId);
  type Capability = OrderStudyView['capability'];
  const requires: Capability['requires'] =
    k === 'COMBO'
      ? ['paper.multileg']
      : k === 'OCO'
        ? ['paper.conditional', 'paper.oco']
        : ['paper.conditional'];
  const reasons: Capability['reasons'] = [];
  if (!configured) reasons.push('PAPER_NOT_CONFIGURED');
  if (!accountListed) reasons.push('ACCOUNT_NOT_LISTED');
  for (const op of requires)
    if (paperUnavailable.includes(op))
      reasons.push(
        op === 'paper.oco'
          ? 'NO_OCO'
          : op === 'paper.multileg'
            ? 'NO_ATOMIC_COMBO'
            : 'NO_CONDITIONAL',
      );
  reasons.push('NO_APPROVAL_CONTRACT');
  return {
    status: 'BLOCKED',
    adapter: 'ibkr-paper',
    configured,
    accountListed,
    connectionVerified: false,
    requires,
    reasons,
    brokerTriggers: 'NONE',
    authorizedLegs: 0,
    splitAllowed: false,
    approvalAvailable: false,
    orderSubmitted: false,
    liveWritesAllowed: false,
  };
}
/** This service has no order, broker, automation or model port. */
export function createOrderStudies(ports: OrderStudyPorts): OrderStudies {
  const time = (): string => new Date(ports.now()).toISOString();
  const key = (id: string, eventId: string): string => ports.digest([id, eventId]);
  const fingerprint = (
    id: string,
    revision: number,
    last: NonNullable<OrderStudyRecord['last']>,
  ): string => ports.digest([id, revision, last.observation]);
  const receipt = (record: OrderStudyRecord, eventId: string): Receipt | null => {
    const { id, last } = record;
    const value = ports.receipt(key(id, eventId));
    if (value === null) return null;
    const parsed = OrderStudyReceiptSchema.safeParse(value);
    requireStudy(
      last &&
        parsed.success &&
        parsed.data.studyId === id &&
        parsed.data.outcome.observation.eventId === eventId &&
        parsed.data.requestHash === fingerprint(id, parsed.data.eventRevision, parsed.data.outcome),
    );
    const { eventRevision, outcome } = parsed.data;
    const { checkedAt, observation, ...result } = outcome;
    if (eventId === last.observation.eventId) {
      requireStudy(
        eventRevision === record.observations && ports.digest(outcome) === ports.digest(last),
      );
    } else {
      // Only a non-triggering observation can precede another accepted quote.
      requireStudy(
        eventRevision < record.observations &&
          result.match === 'NONE' &&
          Date.parse(record.createdAt) <= Date.parse(checkedAt) &&
          Date.parse(checkedAt) <= Date.parse(last.checkedAt) &&
          Date.parse(observation.asOf) <= Date.parse(checkedAt) &&
          Date.parse(observation.asOf) < Date.parse(last.observation.asOf),
      );
    }
    const calculated = studyOutcome(record.spec, observation, Date.parse(checkedAt));
    requireStudy(ports.digest(result) === ports.digest(calculated));
    return parsed.data;
  };
  const verify = (value: unknown, id: string, account: string): OrderStudyRecord => {
    requireStudy(value !== null, 'STUDY_NOT_FOUND', '当前账户未找到此规则。', 404);
    const parsed = OrderStudyRecordSchema.safeParse(value);
    requireStudy(parsed.success && parsed.data.id === id);
    const record = parsed.data;
    requireStudy(
      record.spec.accountId === account,
      'STUDY_NOT_FOUND',
      '当前账户未找到此规则。',
      404,
    );
    if (record.last) requireStudy(receipt(record, record.last.observation.eventId));
    return record;
  };
  const view = (record: OrderStudyRecord, context: StudyContext): OrderStudyView => {
    const asOf = time();
    const effectiveState =
      record.state === 'OPEN' && Date.parse(asOf) >= Date.parse(record.spec.expiresAt)
        ? 'EXPIRED'
        : record.state;
    const result = OrderStudyViewSchema.parse({
      record,
      effectiveState,
      asOf,
      capability: scope(ports, record),
    });
    context.signal.throwIfAborted();
    return result;
  };
  function save(record: OrderStudyRecord, context: StudyContext): OrderStudyView {
    const expected = OrderStudyRecordSchema.parse(record);
    const saved = verify(ports.put(expected), record.id, record.spec.accountId);
    requireStudy(ports.digest(saved) === ports.digest(expected));
    return view(saved, context);
  }
  function mutate(raw: unknown, context: StudyContext, check: boolean): OrderStudyView {
    const checking = check ? parse(OrderStudyCheckSchema.safeParse(raw)) : null;
    const request = checking ?? parse(OrderStudyCancelSchema.safeParse(raw));
    guard(request, context);
    return ports.transaction(() => {
      const { id, revision } = request;
      const record = verify(ports.load(id), id, request.accountId);
      const observation = checking?.observation;
      if (observation) {
        observation.prices.sort((a, b) => a.conid - b.conid);
        const prior = receipt(record, observation.eventId);
        if (prior) {
          requireStudy(
            prior.requestHash === ports.digest([id, revision, observation]),
            'STUDY_EVENT_CONFLICT',
            '同一事件编号不能替换报价或版本。',
          );
          return view(record, context);
        }
      }
      if (
        !observation &&
        ['CANCELLED', 'EXPIRED'].includes(record.state) &&
        revision === record.revision - 1
      )
        return view(record, context);
      requireStudy(record.revision === revision, 'VERSION_CONFLICT', '规则已变化，请刷新后核对。');
      requireStudy(record.state === 'OPEN', 'STUDY_CLOSED', '规则已结束，不能再次触发。');
      const checkedAt = time();
      const now = Date.parse(checkedAt);
      requireStudy(
        now >= Date.parse(record.last?.checkedAt ?? record.createdAt),
        'STUDY_TIME_INVALID',
        '服务器时间早于上次检查。',
      );
      const expired = now >= Date.parse(record.spec.expiresAt);
      if (expired || !observation)
        return save(
          {
            ...record,
            revision: revision + 1,
            state: expired ? 'EXPIRED' : 'CANCELLED',
            closedAt: checkedAt,
          },
          context,
        );
      requireStudy(
        !record.last || Date.parse(observation.asOf) > Date.parse(record.last.observation.asOf),
        'STUDY_OUT_OF_ORDER',
        '新报价必须晚于上一次。',
      );
      const last = { observation, checkedAt, ...studyOutcome(record.spec, observation, now) };
      const hit = last.match !== 'NONE';
      ports.remember(
        key(id, observation.eventId),
        OrderStudyReceiptSchema.parse({
          studyId: id,
          eventRevision: revision,
          requestHash: fingerprint(id, revision, last),
          outcome: last,
        }),
      );
      return save(
        {
          ...record,
          revision: revision + 1,
          observations: record.observations + 1,
          last,
          state: hit ? 'MATCHED' : 'OPEN',
          closedAt: hit ? checkedAt : null,
        },
        context,
      );
    });
  }
  return {
    query(raw, context) {
      const input = parse(OrderStudyListInputSchema.safeParse(raw));
      guard(input, context, false);
      return ports.transaction(() => {
        const { accountId, offset } = input;
        const ids = ports.list(accountId, offset);
        const items = ids
          .slice(0, 10)
          .map((id) => view(verify(ports.load(id), id, accountId), context));
        context.signal.throwIfAborted();
        return OrderStudyPageSchema.parse({ accountId, offset, items, hasMore: ids.length > 10 });
      });
    },
    create(raw, context) {
      const input = parse(OrderStudyCreateSchema.safeParse(raw));
      guard(input, context);
      return ports.transaction(() => {
        const { accountId, spec, requestId } = input;
        const id = ports.digest([accountId, requestId]);
        const old = ports.load(id);
        if (old !== null) {
          const existing = verify(old, id, accountId);
          requireStudy(
            ports.digest(existing.spec) === ports.digest(spec),
            'STUDY_REQUEST_CONFLICT',
            '同一保存编号不能替换规则。',
          );
          return view(existing, context);
        }
        const createdAt = time();
        requireStudy(
          Date.parse(spec.expiresAt) > Date.parse(createdAt),
          'STUDY_EXPIRED',
          '有效期已结束。',
        );
        return save(
          {
            id,
            revision: 1,
            createdAt,
            spec,
            state: 'OPEN',
            closedAt: null,
            observations: 0,
            last: null,
          },
          context,
        );
      });
    },
    check: (raw, context) => mutate(raw, context, true),
    cancel: (raw, context) => mutate(raw, context, false),
  };
}
