import { UiInputError } from '../../shared/input-error.ts';
import { wheelTimingInput } from '../../shared/wheel-timing-input.ts';
import { wheelCashReserves } from '../../shared/wheel-cash-reserves.ts';
import type { JsonObject } from '../../../../../packages/contracts/src/api.ts';

/** An empty text area is not evidence of zero obligations. */
export function buildWheelScenario(form: FormData): JsonObject | undefined {
  const text = (key: string): string => String(form.get(key) ?? '').trim();
  const flag = (key: string): boolean => form.get(key) === 'on';
  if (
    !['nominalCost', 'netPremium', 'shares', 'cash', 'candidates', 'obligations'].some((key) =>
      text(key),
    )
  )
    return undefined;
  const wheel: JsonObject = { currency: text('wheelCurrency') };
  if (!wheel.currency) throw new UiInputError('请明确 Wheel 情景的币种。');
  const position: JsonObject = {};
  for (const key of ['nominalCost', 'netPremium', 'shares'])
    if (text(key)) position[key] = text(key);
  if (Object.keys(position).length) wheel.position = { ...position, confirmed: flag('confirmed') };
  if (text('cash'))
    wheel.cash = {
      amount: text('cash'),
      basis: text('cashBasis'),
      confirmed: flag('cashConfirmed'),
      ...(text('cashBasis') === 'AVAILABLE' ? wheelCashReserves(form) : {}),
    };
  for (const key of ['cashBuffer', 'estimatedFees']) {
    if (!text(key)) continue;
    const value = Number(text(key));
    if (!Number.isFinite(value) || value < 0 || !/^\d+(?:\.\d{1,6})?$/.test(text(key)))
      throw new UiInputError('{field} 需要明确的非负数值，最多六位小数。', { field: key });
    wheel[key] = text(key);
  }
  const parseCandidates = (key: string): JsonObject[] =>
    text(key)
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => {
        const [id, strategy, symbol, contracts, multiplier, strike, extra] = line
          .trim()
          .split(/\s+/);
        if (
          extra ||
          !id ||
          !strategy ||
          !['CC', 'CSP'].includes(strategy) ||
          !symbol ||
          !/^[A-Z][A-Z0-9.-]*$/.test(symbol) ||
          !contracts ||
          !multiplier ||
          !strike ||
          !/^\d+$/.test(contracts) ||
          !/^\d+$/.test(multiplier) ||
          !/^\d+(\.\d+)?$/.test(strike) ||
          !Number.isSafeInteger(Number(contracts)) ||
          !Number.isSafeInteger(Number(multiplier))
        ) {
          throw new UiInputError(
            '义务或候选每行填写：唯一ID CC或CSP 标的 张数 已核验乘数 行权价。',
          );
        }
        return {
          id,
          strategy,
          symbol,
          currency: wheel.currency ?? null,
          contracts: Number(contracts),
          multiplier: Number(multiplier),
          strike,
          standardDeliverableVerified: flag('deliverable'),
        };
      });
  if (text('candidates')) wheel.candidates = parseCandidates('candidates');
  if (flag('obligationsComplete')) wheel.existingObligations = parseCandidates('obligations');
  if (flag('reservationsComplete'))
    wheel.stockReservations = text('reservations')
      .split('\n')
      .filter((line) => line.trim())
      .map((line, index) => {
        const [symbol, shares, extra] = line.trim().split(/\s+/);
        if (
          extra ||
          !symbol ||
          !shares ||
          !/^[A-Z][A-Z0-9.-]*$/.test(symbol) ||
          !/^\d+(\.\d+)?$/.test(shares)
        )
          throw new UiInputError('股份预留每行填写：标的 股数。');
        return { id: `scenario-reservation-${index}`, symbol, shares };
      });
  wheel.dataQuality = {
    ...wheelTimingInput(form),
    fresh: flag('fresh'),
    reconciled: flag('reconciled'),
    complete: flag('complete'),
  };
  wheel.riskChecks = {
    willingToTakeAssignment: flag('assignment'),
    batchPolicyConfirmed: flag('batch'),
    liquidity: flag('liquidity') ? 'PASS' : 'UNKNOWN',
    eventRisk: flag('events') ? 'PASS' : 'UNKNOWN',
    concentration: flag('concentration') ? 'PASS' : 'UNKNOWN',
  };
  return wheel;
}
