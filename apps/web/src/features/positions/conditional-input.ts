import { UiInputError } from '../../shared/input-error.ts';
import {
  ConditionalWorkspaceCreateSchema,
  ConditionalWorkspaceEvaluateSchema,
} from '../../../../../packages/contracts/src/conditional-workspace.ts';
import type { ConditionalWorkspaceRecord } from '../../../../../packages/contracts/src/conditional-workspace.ts';
import type { z } from 'zod';
const text = (form: FormData, key: string): string => String(form.get(key) ?? '').trim();
function integer(form: FormData, key: string): number {
  const value = text(form, key);
  if (!/^\d{1,7}$/.test(value))
    throw new UiInputError('数量、乘数和报价有效秒数须为明确的正整数。');
  return Number(value);
}
export function conditionalCreateInput(
  form: FormData,
): z.infer<typeof ConditionalWorkspaceCreateSchema> {
  const kind = text(form, 'kind');
  const assetClass = text(form, 'assetClass');
  const order = {
    accountId: text(form, 'accountId') || null,
    symbol: text(form, 'symbol').toUpperCase(),
    assetClass,
    side: text(form, 'side'),
    positionEffect: text(form, 'positionEffect'),
    quantity: integer(form, 'quantity'),
    type: 'LIMIT',
    currency: 'USD',
    session: 'REGULAR',
    timeInForce: text(form, 'timeInForce'),
    contract:
      assetClass === 'OPTION'
        ? {
            right: text(form, 'right'),
            underlying: text(form, 'underlying').toUpperCase(),
            multiplier: integer(form, 'multiplier'),
            strike: text(form, 'strike'),
            expiration: text(form, 'expiration'),
            standardDeliverableVerified: form.get('verified') === 'on',
          }
        : null,
  };
  const types = kind === 'OCO' ? ['STOP_LIMIT', 'TAKE_PROFIT_LIMIT'] : [text(form, 'legType')];
  return ConditionalWorkspaceCreateSchema.parse({
    allowedScopes: ['portfolio', 'compute'],
    acknowledgedLocalOnly: form.get('acknowledged') === 'on',
    input: {
      name: text(form, 'name'),
      kind,
      expiresAt: text(form, 'expiresAt'),
      maxAgeMs: integer(form, 'maxAgeSeconds') * 1000,
      legs: types.map((type, index) => ({
        type,
        triggerPrice: text(form, `trigger-${index}`),
        order: {
          ...order,
          limitPrice: text(form, `limit-${index}`),
          estimatedFees: text(form, `fees-${index}`),
        },
      })),
    },
  });
}
export function conditionalEvaluateInput(
  form: FormData,
  record: ConditionalWorkspaceRecord,
  eventId: string,
): z.infer<typeof ConditionalWorkspaceEvaluateSchema> {
  const sourceKind = text(form, 'sourceKind');
  if (!['SYNTHETIC', 'USER_REPORTED_UNVERIFIED'].includes(sourceKind))
    throw new UiInputError('请明确选择报价是合成情景还是本人提供但未独立核实的材料。');
  return ConditionalWorkspaceEvaluateSchema.parse({
    allowedScopes: ['portfolio', 'compute'],
    acknowledgedLocalOnly: form.get('acknowledged') === 'on',
    input: {
      revision: record.revision,
      eventId,
      quote: {
        symbol: record.symbol,
        assetClass: record.assetClass,
        currency: record.currency,
        priceUnit: record.priceUnit,
        contract: record.legs[0]?.order.contract,
        price: text(form, 'price'),
        asOf: text(form, 'asOf'),
        source: text(form, 'source'),
        synthetic: sourceKind === 'SYNTHETIC',
      },
    },
  });
}
