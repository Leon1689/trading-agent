import type { LocalPaperOrderStatus, LocalPaperPosition } from '../../domain/src/local-paper.ts';
import type { LocalPaperFill } from '../../domain/src/local-paper.ts';
import {
  activeLocalRecord,
  assertLocal,
  checkLocalCoverage,
  localActiveContract,
  localDollars,
  localMoneyCents,
  localQuantity,
  localSessionDate,
  validateLocalOrder,
} from '../../domain/src/local-paper.ts';
import type {
  LocalPaperPorts,
  LocalPaperOrder,
  LocalPaperOrderInput,
  LocalPaperAccount,
  LocalPaperPreview,
} from '../../domain/src/local-paper.ts';

/** Personal simulation has no broker port. Financial rules are deterministic domain functions. */
export class LocalPaperService {
  private readonly ports: LocalPaperPorts;
  constructor(ports: LocalPaperPorts) {
    this.ports = ports;
  }
  private require(
    condition: unknown,
    code: string,
    message: string,
    status = 400,
    details?: Record<string, unknown>,
  ): asserts condition {
    assertLocal(condition, this.ports.fail, code, message, status, details);
  }
  private money(value: string | number): number {
    return localMoneyCents(value, this.ports.fail);
  }
  enabled(): void {
    this.require(
      this.ports.policy.mode === 'LOCAL_PAPER',
      'EXECUTION_DISABLED',
      '当前为只读模式；请在服务配置中显式启用本地模拟。',
      403,
    );
  }
  private accountRequired(id: string | null): LocalPaperAccount {
    this.require(id, 'ACCOUNT_REQUIRED', '请明确本地模拟账户。');
    return this.ports.accounts.require(id);
  }
  createAccount(input: {
    name: string;
    currency: 'USD';
    initialCash: string | number;
  }): LocalPaperAccount {
    this.enabled();
    const cashCents = this.money(input.initialCash);
    return this.ports.accounts.save(
      this.ports.id(),
      {
        name: input.name,
        currency: 'USD',
        cashCents,
        positions: {},
        mode: 'LOCAL_PAPER',
        initialCash: localDollars(cashCents),
      },
      0,
    );
  }
  account(id: string): LocalAccountView {
    const row = this.ports.accounts.require(id);
    return { ...row, cash: localDollars(row.cashCents), synthetic: true };
  }
  accounts(): LocalAccountView[] {
    return this.ports.accounts
      .list()
      .map((row) => ({ ...row, cash: localDollars(row.cashCents), synthetic: true }));
  }
  validateOrder(input: LocalPaperOrderInput): LocalPaperOrder {
    return validateLocalOrder(input, this.ports.now(), this.ports.fail);
  }
  preview(input: LocalPaperOrderInput): LocalPaperPreview {
    const order = this.validateOrder(input);
    const confirmationToken = this.ports.token();
    const id = this.ports.id();
    const expiresAt = new Date(
      this.ports.now() + this.ports.policy.orderPreviewTtlMs,
    ).toISOString();
    const account = order.accountId ? this.ports.accounts.require(order.accountId) : null;
    this.ports.orders.save(
      id,
      {
        order,
        status: 'DRAFT',
        expiresAt,
        tokenHash: this.ports.hash(confirmationToken),
        accountRevision: account?.revision ?? null,
        synthetic: true,
      },
      0,
    );
    return {
      id,
      confirmationToken,
      expiresAt,
      order,
      status: 'DRAFT',
      executionEnabled: this.ports.policy.mode === 'LOCAL_PAPER',
      requiresHumanConfirmation: true,
    };
  }
  orders(accountId?: string): PublicLocalOrder[] {
    return this.ports.orders
      .list({ accountId, limit: 1000 })
      .map(({ tokenHash: _token, ...row }) => row);
  }
  private requireActiveContract(order: LocalPaperOrder): void {
    localActiveContract(order, this.ports.now(), this.ports.fail);
  }
  private coverage(account: LocalPaperAccount, candidate: LocalPaperOrder | null): void {
    checkLocalCoverage(
      account,
      this.ports.orders.list({ accountId: account.id, activeOnly: true }),
      candidate,
      this.ports.fail,
    );
  }
  replaceDraft(input: {
    id: string;
    revision: number;
    patch: Partial<LocalPaperOrderInput>;
  }): LocalPaperPreview {
    return this.ports.transaction(() => {
      const row = this.ports.orders.require(input.id);
      this.require(
        row.status === 'DRAFT' && row.revision === input.revision,
        'ORDER_STATE',
        '只能替换当前版本的未确认草稿。',
        409,
      );
      const next = this.preview({ ...row.order, ...input.patch });
      this.ports.orders.save(
        row.id,
        { ...row, status: 'CANCELLED', supersededBy: next.id },
        row.revision,
      );
      return next;
    });
  }
  confirm({ id, confirmationToken }: { id: string; confirmationToken: string }): LocalConfirmation {
    this.enabled();
    this.expireDayOrders();
    return this.ports.transaction(() => {
      const draft = this.ports.orders.require(id);
      this.require(
        typeof confirmationToken === 'string' &&
          this.ports.hash(confirmationToken) === draft.tokenHash,
        'CONFIRMATION_REQUIRED',
        '确认凭证无效。',
        403,
      );
      this.requireActiveContract(draft.order);
      if (draft.status !== 'DRAFT') {
        this.require(
          ['OPEN', 'PARTIALLY_FILLED', 'FILLED', 'CANCELLED'].includes(draft.status),
          'ORDER_STATE',
          '订单状态不允许确认。',
          409,
        );
        return { id, status: draft.status, repeated: true, synthetic: true };
      }
      this.require(
        Date.parse(draft.expiresAt ?? '') > this.ports.now(),
        'PREVIEW_EXPIRED',
        '预览已过期，请重新预览。',
        409,
      );
      const account = this.accountRequired(draft.order.accountId);
      this.require(
        account.revision === draft.accountRevision,
        'VERSION_CONFLICT',
        '账户在预览后已变化，请重新核对。',
        409,
      );
      this.coverage(account, draft.order);
      const position = account.positions[draft.order.symbol];
      const sameContract = (value: unknown): boolean =>
        JSON.stringify(value ?? null) === JSON.stringify(draft.order.contract);
      this.require(
        !position ||
          (position.assetClass === draft.order.assetClass && sameContract(position.contract)),
        'CONTRACT_CONFLICT',
        '证券标识对应的合约信息不一致。',
        409,
      );
      const pending = this.ports.orders
        .list({ accountId: account.id, activeOnly: true })
        .filter((o) => o.order.symbol === draft.order.symbol)
        .map((o) => activeLocalRecord(o, this.ports.fail));
      this.require(
        pending.every(
          (o) =>
            o.order.assetClass === draft.order.assetClass &&
            sameContract(o.order.contract) &&
            o.order.side === draft.order.side &&
            o.order.positionEffect === draft.order.positionEffect,
        ),
        'ORDER_CONFLICT',
        '同一标的存在方向或合约不同的未完成订单，请先处理。',
        409,
      );
      if (draft.order.positionEffect === 'CLOSE') {
        const sign = draft.order.side === 'BUY' ? -1 : 1;
        const closing = pending
          .filter((o) => o.order.positionEffect === 'CLOSE' && o.order.side === draft.order.side)
          .reduce((n, o) => n + o.remainingQuantity, 0);
        this.require(
          position &&
            Math.sign(position.quantity) === sign &&
            Math.abs(position.quantity) >= draft.order.quantity + closing,
          'CLOSE_COVERAGE',
          '可平仓数量不足。',
          409,
        );
      } else {
        this.require(
          draft.order.assetClass !== 'STOCK' || draft.order.side === 'BUY',
          'NAKED_STOCK',
          '本地模拟不支持股票裸卖。',
        );
        this.require(
          !position ||
            position.quantity === 0 ||
            Math.sign(position.quantity) === (draft.order.side === 'BUY' ? 1 : -1),
          'POSITION_EFFECT',
          '已有反向仓位，请先明确平仓。',
        );
      }
      this.ports.orders.save(
        id,
        {
          ...draft,
          status: 'OPEN',
          remainingQuantity: draft.order.quantity,
          filledQuantity: 0,
          paidFeesCents: 0,
          acceptedAt: new Date(this.ports.now()).toISOString(),
          acceptedSessionDate: localSessionDate(this.ports.now()),
        },
        draft.revision,
      );
      this.ports.accounts.save(account.id, account, account.revision);
      this.ports.audit({ operation: 'paper.order.confirm', orderId: id, mode: 'LOCAL_PAPER' });
      return { id, status: 'OPEN', synthetic: true, message: '已进入本地模拟订单簿，未发往券商。' };
    });
  }
  cancel({ id, revision }: { id: string; revision: number }): PublicLocalOrder {
    this.enabled();
    this.expireDayOrders();
    return this.ports.transaction(() => {
      const row = this.ports.orders.require(id);
      this.require(
        row.revision === revision && ['OPEN', 'PARTIALLY_FILLED', 'DRAFT'].includes(row.status),
        'ORDER_STATE',
        '订单已变化或无法撤销。',
        409,
      );
      const result = this.ports.orders.save(id, { ...row, status: 'CANCELLED' }, revision);
      if (row.order.accountId) {
        const a = this.accountRequired(row.order.accountId);
        this.ports.accounts.save(a.id, a, a.revision);
      }
      this.ports.audit({ operation: 'paper.order.cancel', orderId: id, synthetic: true });
      const { tokenHash: _tokenHash, ...safe } = result;
      return safe;
    });
  }
  /** Explicit manual simulation fill; caller-supplied prices are not market evidence or broker fills. */
  fill({
    id,
    revision,
    quantity: count,
    price,
    fee,
    eventId,
  }: {
    id: string;
    revision: number;
    quantity: number;
    price: string | number;
    fee: string | number;
    eventId: string;
  }): LocalPaperFill {
    this.enabled();
    this.expireDayOrders();
    this.require(
      typeof eventId === 'string' && eventId.length > 0 && eventId.length <= 120,
      'EVENT_ID_REQUIRED',
      '模拟成交需要唯一事件ID。',
    );
    return this.ports.transaction(() => {
      const previous = this.ports.fills.get(eventId);
      if (previous) {
        this.require(
          previous.orderId === id &&
            previous.quantity === Number(count) &&
            previous.price === localDollars(this.money(price)) &&
            previous.fee === localDollars(this.money(fee)),
          'EVENT_CONFLICT',
          '成交ID已用于不同内容。',
          409,
        );
        return previous;
      }
      const row = this.ports.orders.require(id);
      this.require(
        ['OPEN', 'PARTIALLY_FILLED'].includes(row.status),
        'ORDER_STATE',
        '订单状态不允许新增模拟成交。',
        409,
      );
      const active = activeLocalRecord(row, this.ports.fail);
      const qty = localQuantity(count, this.ports.fail);
      const px = this.money(price);
      const fees = this.money(fee);
      this.require(
        row.revision === revision &&
          ['OPEN', 'PARTIALLY_FILLED'].includes(row.status) &&
          qty <= active.remainingQuantity,
        'ORDER_STATE',
        '成交数量或订单版本无效。',
        409,
      );
      this.requireActiveContract(row.order);
      const o = row.order;
      const a = this.accountRequired(o.accountId);
      this.require(
        px > 0 &&
          (o.side === 'BUY' ? px <= this.money(o.limitPrice) : px >= this.money(o.limitPrice)),
        'LIMIT_VIOLATION',
        '模拟成交价格违反限价。',
      );
      const mult = o.assetClass === 'OPTION' ? Number(o.contract.multiplier) : 1;
      const notional = qty * mult * px;
      this.require(Number.isSafeInteger(notional), 'OVERFLOW', '模拟成交金额超出范围。');
      const prior = a.positions[o.symbol] ?? {
        symbol: o.symbol,
        assetClass: o.assetClass,
        contract: o.contract,
        quantity: 0,
      };
      const signed = o.side === 'BUY' ? qty : -qty;
      this.require(
        prior.assetClass === o.assetClass &&
          JSON.stringify(prior.contract ?? null) === JSON.stringify(o.contract),
        'CONTRACT_CONFLICT',
        '模拟持仓合约信息不一致。',
        409,
      );
      if (o.positionEffect === 'CLOSE')
        this.require(
          Math.sign(prior.quantity) === -Math.sign(signed) && Math.abs(prior.quantity) >= qty,
          'CLOSE_COVERAGE',
          '当前仓位不足以平仓。',
          409,
        );
      else
        this.require(
          prior.quantity === 0 || Math.sign(prior.quantity) === Math.sign(signed),
          'POSITION_EFFECT',
          '模拟持仓方向已变化，请重新预览。',
          409,
        );
      a.cashCents += (o.side === 'BUY' ? -notional : notional) - fees;
      this.require(
        Number.isSafeInteger(a.cashCents) && a.cashCents >= 0,
        'CASH_OVERFLOW',
        '模拟现金不足或金额超出范围。',
        409,
      );
      a.positions[o.symbol] = { ...prior, quantity: prior.quantity + signed };
      const remaining = active.remainingQuantity - qty;
      this.ports.orders.save(
        id,
        {
          ...row,
          status: remaining ? 'PARTIALLY_FILLED' : 'FILLED',
          remainingQuantity: remaining,
          filledQuantity: active.filledQuantity + qty,
          paidFeesCents: (row.paidFeesCents ?? 0) + fees,
        },
        row.revision,
      );
      this.coverage(a, null);
      this.ports.accounts.save(a.id, a, a.revision);
      const fill = this.ports.fills.save(eventId, {
        orderId: id,
        accountId: a.id,
        symbol: o.symbol,
        quantity: qty,
        price: localDollars(px),
        fee: localDollars(fees),
        synthetic: true,
        source: 'USER_SIMULATION_INPUT',
        occurredAt: new Date(this.ports.now()).toISOString(),
      });
      this.ports.audit({ operation: 'paper.fill', eventId, orderId: id, synthetic: true });
      return fill;
    });
  }
  /** DAY is a local simulation session date, not an exchange calendar or a broker cancellation. */
  expireDayOrders(): string[] {
    if (this.ports.policy.mode !== 'LOCAL_PAPER') return [];
    return this.ports.transaction(() => {
      const expired: string[] = [];
      const touched = new Set<string>();
      const today = localSessionDate(this.ports.now());
      for (const row of this.ports.orders.list({ activeOnly: true }))
        if (
          row.order.timeInForce === 'DAY' &&
          localSessionDate(activeLocalRecord(row, this.ports.fail).acceptedAt) < today
        ) {
          this.ports.orders.save(
            row.id,
            { ...row, status: 'EXPIRED', expiredAt: new Date(this.ports.now()).toISOString() },
            row.revision,
          );
          expired.push(row.id);
          this.require(row.order.accountId, 'ACCOUNT_REQUIRED', '模拟订单缺少账户。');
          touched.add(row.order.accountId);
        }
      for (const id of touched) {
        const account = this.accountRequired(id);
        this.ports.accounts.save(id, account, account.revision);
      }
      return expired;
    });
  }
}

export type LocalAccountView = {
  cash: string;
  synthetic: boolean;
  id: string;
  revision: number;
  name: string;
  currency: 'USD';
  cashCents: number;
  positions: Record<string, LocalPaperPosition>;
  mode: 'LOCAL_PAPER';
  initialCash: string;
};

export type LocalConfirmation =
  | {
      id: string;
      status: 'CANCELLED' | 'OPEN' | 'PARTIALLY_FILLED' | 'FILLED' | 'EXPIRED';
      repeated: boolean;
      synthetic: boolean;
      message?: undefined;
    }
  | { id: string; status: string; synthetic: boolean; message: string; repeated?: undefined };

export type PublicLocalOrder = {
  [metadata: string]: unknown;
  id: string;
  revision: number;
  order: LocalPaperOrder;
  status: LocalPaperOrderStatus;
  expiresAt?: string;
  acceptedAt?: string;
  accountRevision?: number | null;
  remainingQuantity?: number;
  filledQuantity?: number;
  paidFeesCents?: number;
};
