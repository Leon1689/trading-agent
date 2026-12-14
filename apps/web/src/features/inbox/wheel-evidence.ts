import { WheelCollateralBindingSchema } from '../../../../../packages/contracts/src/wheel-collateral.ts';
import { UiInputError } from '../../shared/input-error.ts';
import { WheelOrderResourceLinksSchema } from '../../../../../packages/contracts/src/order-resources.ts';
import { wheelTimingInput } from '../../shared/wheel-timing-input.ts';
import { wheelCashReserves } from '../../shared/wheel-cash-reserves.ts';
import type { JsonObject } from '../../../../../packages/contracts/src/api.ts';
import type { Order } from '../../shared/models.ts';

export function needsWheelEvidence(order: Order): boolean {
  return (
    order.fields.assetClass === 'OPTION' &&
    order.fields.side === 'SELL' &&
    order.fields.positionEffect === 'OPEN'
  );
}
export function buildWheelEvidence(order: Order, form: FormData): JsonObject {
  const fields = order.fields;
  const strategy = fields.right === 'CALL' ? 'CC' : 'CSP';
  const text = (key: string): string => String(form.get(key) ?? '').trim();
  const flag = (key: string): boolean => form.get(key) === 'on';
  const decimal = (key: string): string => {
    const value = text(key);
    if (!/^-?\d+(?:\.\d+)?$/.test(value))
      throw new UiInputError('请填写有效的 {field}，未知值不能填为0。', { field: key });
    return value;
  };
  if (
    !fields.symbol ||
    fields.quantity === undefined ||
    fields.multiplier === undefined ||
    !fields.strike ||
    !fields.currency
  ) {
    throw new UiInputError('订单的标的、数量、乘数、行权价或币种不完整，不能核对。');
  }
  const existingObligations: JsonObject[] = [];
  for (const [index, line] of text('obligations')
    .split('\n')
    .filter((line) => line.trim())
    .entries()) {
    const parts = line.trim().split(/\s+/);
    const id = parts.length === 6 ? parts.shift() : `review-obligation-${index}`;
    const [kind, symbol, contracts, multiplier, strike] = parts;
    if (
      parts.length !== 5 ||
      !id ||
      id.length > 120 ||
      !kind ||
      !['CC', 'CSP'].includes(kind) ||
      !symbol ||
      !/^[A-Z][A-Z0-9.-]*$/.test(symbol) ||
      !contracts ||
      !multiplier ||
      !strike ||
      !/^\d+$/.test(contracts) ||
      !/^\d+$/.test(multiplier) ||
      !/^\d+(\.\d+)?$/.test(strike)
    ) {
      throw new UiInputError('已有义务每行填写：唯一ID CC或CSP 标的 张数 已核验乘数 行权价。');
    }
    existingObligations.push({
      id,
      strategy: kind,
      symbol,
      currency: fields.currency,
      contracts: Number(contracts),
      multiplier: Number(multiplier),
      strike,
      standardDeliverableVerified: flag('deliverable'),
    });
  }
  const reservations: JsonObject[] = [];
  for (const [index, line] of text('reservations')
    .split('\n')
    .filter((line) => line.trim())
    .entries()) {
    const parts = line.trim().split(/\s+/);
    const id = parts.length === 3 ? parts.shift() : `review-reservation-${index}`;
    const [symbol, shares, extra] = parts;
    if (
      !id ||
      id.length > 120 ||
      !symbol ||
      !shares ||
      extra ||
      !/^[A-Z][A-Z0-9.-]*$/.test(symbol) ||
      !/^\d+(\.\d+)?$/.test(shares)
    ) {
      throw new UiInputError('卖股/其他预留每行填写：唯一ID 标的 股数。');
    }
    reservations.push({ id, symbol, shares });
  }
  const evidence: JsonObject = {
    strategy,
    symbol: fields.symbol,
    currency: fields.currency,
    candidates: [
      {
        id: order.id,
        strategy,
        symbol: fields.symbol,
        currency: fields.currency,
        contracts: fields.quantity,
        multiplier: fields.multiplier,
        strike: fields.strike,
        standardDeliverableVerified: flag('deliverable'),
      },
    ],
    dataQuality: {
      ...wheelTimingInput(form),
      fresh: flag('fresh'),
      reconciled: flag('reconciled'),
      complete: flag('complete'),
    },
    riskChecks: {
      willingToTakeAssignment: flag('assignment'),
      batchPolicyConfirmed: flag('batch'),
      liquidity: flag('liquidity') ? 'PASS' : 'UNKNOWN',
      eventRisk: flag('events') ? 'PASS' : 'UNKNOWN',
      concentration: flag('concentration') ? 'PASS' : 'UNKNOWN',
    },
  };
  if (form.has('wheelSnapshotBinding')) {
    if (!flag('wheelSnapshotReviewed') || form.getAll('wheelSnapshotBinding').length !== 1)
      throw new UiInputError('请先核对本次固定账户快照。');
    try {
      evidence.snapshotBinding = WheelCollateralBindingSchema.parse(
        JSON.parse(text('wheelSnapshotBinding')),
      );
    } catch {
      throw new UiInputError('请重新读取并核对本账户最新固定快照，旧的确认材料不能继续使用。');
    }
  }
  if (flag('obligationsComplete')) evidence.existingObligations = existingObligations;
  if (flag('reservationsComplete')) evidence.stockReservations = reservations;
  if (strategy === 'CC')
    evidence.position = {
      nominalCost: decimal('nominalCost'),
      netPremium: decimal('netPremium'),
      shares: decimal('shares'),
      confirmed: flag('positionConfirmed'),
    };
  else {
    evidence.cash = {
      amount: decimal('cash'),
      basis: text('basis'),
      confirmed: flag('cashConfirmed'),
      ...(text('basis') === 'AVAILABLE' ? wheelCashReserves(form) : {}),
    };
    evidence.cashBuffer = decimal('cashBuffer');
  }
  if (text('estimatedFees')) evidence.estimatedFees = decimal('estimatedFees');
  return evidence;
}

export function buildOrderResourceLinks(
  form: FormData,
): ReturnType<typeof WheelOrderResourceLinksSchema.parse> {
  const values = form.getAll('wheelLocalOrder').map((value) => {
    if (typeof value !== 'string') throw new UiInputError('本地订单关联格式无效，请重新读取。');
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new UiInputError('本地订单关联格式无效，请重新读取。');
    }
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !('orderId' in parsed) ||
      typeof parsed.orderId !== 'string'
    )
      throw new UiInputError('本地订单关联格式无效，请重新读取。');
    return {
      ...parsed,
      resourceId: String(form.get(`wheelResource:${parsed.orderId}`) ?? '').trim(),
    };
  });
  const result = WheelOrderResourceLinksSchema.safeParse(values);
  if (!result.success) throw new UiInputError('本地订单关联格式无效，请重新读取。');
  return result.data;
}
