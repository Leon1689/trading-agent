/** Local simulation contracts cannot be confused with broker orders or fills. */
export type LocalPaperError = (
  code: string,
  message: string,
  status?: number,
  details?: Record<string, unknown>,
) => Error;
export interface LocalOptionContract {
  right: 'CALL' | 'PUT';
  underlying: string;
  multiplier: number;
  strike: string;
  expiration: string;
  standardDeliverableVerified: true;
}
interface LocalOrderCommon {
  accountId: string | null;
  symbol: string;
  side: 'BUY' | 'SELL';
  positionEffect: 'OPEN' | 'CLOSE';
  quantity: number;
  type: 'LIMIT';
  limitPrice: string;
  currency: 'USD';
  timeInForce: 'DAY' | 'GTC';
  session: 'REGULAR';
  estimatedFees: string;
  mode: 'LOCAL_PAPER';
}
export type LocalPaperOrder = LocalOrderCommon &
  (
    | { assetClass: 'STOCK'; contract: null }
    | { assetClass: 'OPTION'; contract: LocalOptionContract }
  );
export type LocalPaperOrderStatus =
  'DRAFT' | 'OPEN' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELLED' | 'EXPIRED';
export interface LocalPaperPreview {
  id: string;
  confirmationToken: string;
  expiresAt: string;
  order: LocalPaperOrder;
  status: 'DRAFT';
  executionEnabled: boolean;
  requiresHumanConfirmation: true;
}
export interface LocalPaperOrderRecord {
  id: string;
  revision: number;
  order: LocalPaperOrder;
  status: LocalPaperOrderStatus;
  expiresAt?: string;
  acceptedAt?: string;
  tokenHash?: string;
  accountRevision?: number | null;
  remainingQuantity?: number;
  filledQuantity?: number;
  paidFeesCents?: number;
  [metadata: string]: unknown;
}
export type LocalPaperOrderInput = Omit<
  LocalOrderCommon,
  'accountId' | 'mode' | 'limitPrice' | 'estimatedFees'
> & {
  accountId?: string | null;
  assetClass: 'STOCK' | 'OPTION';
  limitPrice: string | number;
  estimatedFees: string | number;
  contract?: (Omit<LocalOptionContract, 'strike'> & { strike: string | number }) | null;
};
export function localMoneyCents(value: string | number, fail: LocalPaperError): number {
  const text = String(value);
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(text))
    throw fail('INVALID_MONEY', '金额必须非负且最多两位小数。');
  const [whole, part = ''] = text.split('.');
  if (whole === undefined) throw fail('INVALID_MONEY', '金额无效。');
  return Number(BigInt(whole) * 100n + BigInt(part.padEnd(2, '0')));
}
export function localDollars(cents: number): string {
  return (cents / 100).toFixed(2);
}

export interface LocalPaperPosition {
  symbol: string;
  assetClass: 'STOCK' | 'OPTION';
  contract: LocalOptionContract | null;
  quantity: number;
  [metadata: string]: unknown;
}
export interface LocalPaperAccount {
  id: string;
  revision: number;
  name: string;
  currency: 'USD';
  cashCents: number;
  positions: Record<string, LocalPaperPosition>;
  mode: 'LOCAL_PAPER';
  initialCash: string;
  [metadata: string]: unknown;
}
export interface LocalPaperFill {
  id: string;
  revision: number;
  orderId: string;
  accountId: string;
  symbol: string;
  quantity: number;
  price: string;
  fee: string;
  synthetic: true;
  source: 'USER_SIMULATION_INPUT';
  occurredAt: string;
  [metadata: string]: unknown;
}
export interface LocalPaperPolicy {
  mode: 'READ_ONLY' | 'LOCAL_PAPER' | 'IBKR_PAPER';
  orderPreviewTtlMs: number;
}
export interface LocalPaperPorts {
  policy: LocalPaperPolicy;
  accounts: {
    require(id: string): LocalPaperAccount;
    list(): LocalPaperAccount[];
    save(
      id: string,
      value: Omit<LocalPaperAccount, 'id' | 'revision'>,
      revision: number,
    ): LocalPaperAccount;
  };
  orders: {
    require(id: string): LocalPaperOrderRecord;
    list(query: {
      accountId?: string;
      activeOnly?: boolean;
      limit?: number;
    }): LocalPaperOrderRecord[];
    save(
      id: string,
      value: Omit<LocalPaperOrderRecord, 'id' | 'revision'>,
      revision: number,
    ): LocalPaperOrderRecord;
  };
  fills: {
    get(id: string): LocalPaperFill | null;
    save(id: string, value: Omit<LocalPaperFill, 'id' | 'revision'>): LocalPaperFill;
  };
  audit(event: {
    operation: 'paper.order.confirm' | 'paper.fill' | 'paper.order.cancel';
    orderId: string;
    eventId?: string;
    mode?: 'LOCAL_PAPER';
    synthetic?: true;
  }): void;
  transaction<T>(work: () => T): T;
  now(): number;
  id(): string;
  token(): string;
  hash(value: string): string;
  fail: LocalPaperError;
}
export function assertLocal(
  condition: unknown,
  fail: LocalPaperError,
  code: string,
  message: string,
  status = 400,
  details?: Record<string, unknown>,
): asserts condition {
  if (!condition) throw fail(code, message, status, details);
}
export function localSessionDate(instant: number | string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (type: string): string => {
    const part = parts.find((p) => p.type === type);
    if (!part) throw new Error('New York session date could not be determined.');
    return part.value;
  };
  return `${get('year')}-${get('month')}-${get('day')}`;
}
export function localQuantity(value: number, fail: LocalPaperError): number {
  assertLocal(
    Number.isSafeInteger(value) && value > 0 && value <= 1000000,
    fail,
    'INVALID_QUANTITY',
    '模拟数量须为1到1000000的整数。',
  );
  return value;
}
export function localActiveContract(
  order: LocalPaperOrder,
  now: number,
  fail: LocalPaperError,
): void {
  if (order.assetClass === 'OPTION')
    assertLocal(
      Date.parse(order.contract.expiration) > now,
      fail,
      'CONTRACT_EXPIRED',
      '合约已到本地保守截止日，禁止确认或新增模拟成交；未执行行权、交割或仓位结算。',
      409,
    );
}
export function activeLocalRecord(
  row: LocalPaperOrderRecord,
  fail: LocalPaperError,
): ActiveLocalPaperRecord {
  assertLocal(
    ['OPEN', 'PARTIALLY_FILLED'].includes(row.status) &&
      typeof row.remainingQuantity === 'number' &&
      typeof row.filledQuantity === 'number' &&
      typeof row.acceptedAt === 'string' &&
      Number.isSafeInteger(row.remainingQuantity) &&
      row.remainingQuantity > 0 &&
      Number.isSafeInteger(row.filledQuantity) &&
      row.filledQuantity >= 0 &&
      row.remainingQuantity + row.filledQuantity === row.order.quantity &&
      Number.isFinite(Date.parse(row.acceptedAt)),
    fail,
    'ORDER_RECORD_INVALID',
    '活动模拟订单缺少可核对的数量或接收时间。',
    409,
  );
  return {
    ...row,
    remainingQuantity: row.remainingQuantity,
    filledQuantity: row.filledQuantity,
    acceptedAt: row.acceptedAt,
  };
}
export function validateLocalOrder(
  input: LocalPaperOrderInput,
  now: number,
  fail: LocalPaperError,
): LocalPaperOrder {
  const count = localQuantity(input.quantity, fail);
  const price = localMoneyCents(input.limitPrice, fail);
  assertLocal(price > 0, fail, 'INVALID_PRICE', '限价须大于零。');
  const common = {
    accountId: input.accountId ?? null,
    symbol: input.symbol,
    side: input.side,
    positionEffect: input.positionEffect,
    quantity: count,
    type: input.type,
    limitPrice: localDollars(price),
    currency: input.currency,
    timeInForce: input.timeInForce,
    session: input.session,
    estimatedFees: localDollars(localMoneyCents(input.estimatedFees, fail)),
    mode: 'LOCAL_PAPER' as const,
  };
  if (input.assetClass === 'STOCK') {
    assertLocal(!input.contract, fail, 'CONTRACT_CONFLICT', '股票订单不能携带期权合约。');
    return { ...common, assetClass: 'STOCK', contract: null };
  }
  assertLocal(input.contract, fail, 'CONTRACT_REQUIRED', '缺少完整期权合约。');
  const source = input.contract;
  localQuantity(source.multiplier, fail);
  assertLocal(
    localMoneyCents(source.strike, fail) > 0,
    fail,
    'INVALID_STRIKE',
    '期权执行价必须大于零。',
  );
  assertLocal(
    Date.parse(source.expiration) > now,
    fail,
    'INVALID_EXPIRATION',
    '期权到期日必须是未来有效日期。',
  );
  return {
    ...common,
    assetClass: 'OPTION',
    contract: {
      right: source.right,
      underlying: source.underlying,
      multiplier: source.multiplier,
      strike: localDollars(localMoneyCents(source.strike, fail)),
      expiration: source.expiration,
      standardDeliverableVerified: true,
    },
  };
}
/** All active obligations are supplied; display-page limits must never reduce risk inputs. */
export function checkLocalCoverage(
  account: LocalPaperAccount,
  active: LocalPaperOrderRecord[],
  candidate: LocalPaperOrder | null,
  fail: LocalPaperError,
): void {
  let cashReserved = 0;
  const sharesReserved: Record<string, number> = {};
  const add = (
    order: Pick<LocalPaperOrder, 'assetClass' | 'contract' | 'symbol' | 'side' | 'positionEffect'>,
    count: number,
    price: number,
    fee = 0,
  ): void => {
    const multiplier = order.assetClass === 'OPTION' ? order.contract?.multiplier : 1;
    assertLocal(multiplier, fail, 'UNVERIFIED_CONTRACT', '期权乘数未核实。');
    if (order.side === 'BUY') cashReserved += count * multiplier * price + fee;
    else if (order.assetClass === 'STOCK') {
      sharesReserved[order.symbol] = (sharesReserved[order.symbol] ?? 0) + count;
      // Fees cannot be funded using sale proceeds that have not filled yet.
      cashReserved += fee;
    } else if (order.positionEffect === 'OPEN') {
      assertLocal(order.contract, fail, 'UNVERIFIED_CONTRACT', '期权交割物未核实。');
      if (order.contract.right === 'PUT')
        cashReserved += count * multiplier * localMoneyCents(order.contract.strike, fail) + fee;
      else {
        sharesReserved[order.contract.underlying] =
          (sharesReserved[order.contract.underlying] ?? 0) + count * multiplier;
        cashReserved += fee;
      }
    } else cashReserved += fee;
  };
  for (const position of Object.values(account.positions))
    if (position.assetClass === 'OPTION' && position.quantity < 0)
      add({ ...position, side: 'SELL', positionEffect: 'OPEN' }, -position.quantity, 0);
  for (const raw of active) {
    const row = activeLocalRecord(raw, fail);
    add(
      row.order,
      row.remainingQuantity,
      localMoneyCents(row.order.limitPrice, fail),
      Math.max(0, localMoneyCents(row.order.estimatedFees, fail) - (row.paidFeesCents ?? 0)),
    );
  }
  if (candidate)
    add(
      candidate,
      candidate.quantity,
      localMoneyCents(candidate.limitPrice, fail),
      localMoneyCents(candidate.estimatedFees, fail),
    );
  assertLocal(Number.isSafeInteger(cashReserved), fail, 'OVERFLOW', '模拟占用金额超出范围。');
  assertLocal(
    account.cashCents >= cashReserved,
    fail,
    'CASH_COVERAGE',
    '模拟现金不足以覆盖全部挂单及Put接货义务。',
    409,
    { cash: localDollars(account.cashCents), reserved: localDollars(cashReserved) },
  );
  for (const [symbol, count] of Object.entries(sharesReserved))
    assertLocal(
      Number.isSafeInteger(count) &&
        account.positions[symbol]?.assetClass === 'STOCK' &&
        (account.positions[symbol]?.quantity ?? 0) >= count,
      fail,
      'SHARE_COVERAGE',
      '模拟股份不足或已被其他Call/卖单占用。',
      409,
      { symbol, required: count },
    );
}

/** Exact calculation result; unknown values retain their nullable representation. */
export type ActiveLocalPaperRecord = {
  remainingQuantity: number;
  filledQuantity: number;
  acceptedAt: string;
  id: string;
  revision: number;
  order: LocalPaperOrder;
  status: LocalPaperOrderStatus;
  expiresAt?: string;
  tokenHash?: string;
  accountRevision?: number | null;
  paidFeesCents?: number;
};
