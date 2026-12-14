import { localDollars, localMoneyCents } from './local-paper.ts';
import type {
  LocalOptionContract,
  LocalPaperError,
  LocalPaperOrder,
  LocalPaperOrderInput,
  LocalPaperOrderRecord,
  LocalPaperPreview,
} from './local-paper.ts';
export type ConditionalStatus = 'ARMED' | 'TRIGGERED' | 'EXPIRED' | 'CANCELLED';
export interface ConditionalLeg {
  id: string;
  type: 'STOP_LIMIT' | 'TAKE_PROFIT_LIMIT';
  triggerPrice: string;
  order: LocalPaperOrder;
  status: ConditionalStatus | 'CANCELLED_BY_OCO';
}
export interface ConditionalInput {
  name: string;
  kind: 'SINGLE' | 'OCO';
  maxAgeMs: number;
  expiresAt: string;
  legs: Array<{
    type: ConditionalLeg['type'];
    triggerPrice: string | number;
    order: LocalPaperOrderInput;
  }>;
}
export interface ConditionalQuote {
  symbol: string;
  assetClass: 'STOCK' | 'OPTION';
  currency: 'USD';
  priceUnit: 'USD_PER_SHARE' | 'USD_PER_UNDERLYING_UNIT';
  contract: LocalOptionContract | null;
  price: string;
  asOf: string;
  source: string;
  synthetic: boolean;
}
export interface ConditionalQuoteInput extends Omit<ConditionalQuote, 'contract' | 'price'> {
  contract?: LocalOptionContract | null;
  price: string | number;
}
export interface ConditionalBody {
  name: string;
  kind: 'SINGLE' | 'OCO';
  maxAgeMs: number;
  expiresAt: string;
  symbol: string;
  assetClass: 'STOCK' | 'OPTION';
  currency: 'USD';
  priceUnit: ConditionalQuote['priceUnit'];
  accountId: string | null;
  legs: ConditionalLeg[];
  status: ConditionalStatus;
  createdAt: string;
  mode: 'LOCAL_CONDITIONAL_PREVIEW';
  reservesResources: false;
  submitsOrder: false;
  requiresHumanConfirmation: true;
  lastQuote?: ConditionalQuote;
  lastEventId?: string;
  triggeredLegId?: string;
  draftId?: string;
  [metadata: string]: unknown;
}
export interface ConditionalRecord extends ConditionalBody {
  id: string;
  revision: number;
}
export interface ConditionalResult {
  condition: ConditionalRecord;
  matched: boolean;
  orderSubmitted: false;
  draft?: LocalPaperPreview | Omit<LocalPaperPreview, 'confirmationToken'>;
  requiresHumanConfirmation?: true;
  quoteAuthority?: 'SYNTHETIC_SCENARIO' | 'USER_REPORTED_QUOTE_UNVERIFIED';
  reason?: 'EXPIRED';
  repeated?: true;
  confirmationTokenAvailable?: false;
}
export interface ConditionalPorts {
  conditions: {
    require(id: string): ConditionalRecord;
    list(page: { limit: number; offset: number }): ConditionalRecord[];
    save(id: string, value: ConditionalBody, revision: number): ConditionalRecord;
  };
  evaluations: {
    get(id: string): { inputHash: string; result: ConditionalResult } | null;
    create(
      id: string,
      value: { inputHash: string; eventId: string; conditionId: string; result: ConditionalResult },
    ): void;
  };
  accounts: { require(id: string): void };
  drafts: {
    validate(input: LocalPaperOrderInput): LocalPaperOrder;
    preview(input: LocalPaperOrder): LocalPaperPreview;
    require(id: string): LocalPaperOrderRecord;
    supersede(record: LocalPaperOrderRecord, nextId: string): void;
  };
  audit: {
    evaluated(input: {
      conditionId: string;
      matched: boolean;
      eventId: string;
      synthetic: boolean;
    }): void;
  };
  now(): number;
  newId(): string;
  digest(value: unknown): string;
  transaction<T>(work: () => T): T;
  fail: LocalPaperError;
}
export function conditionalTime(value: string, label: string, fail: LocalPaperError): number {
  if (
    !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    !Number.isFinite(Date.parse(value.slice(0, 10))) ||
    new Date(value.slice(0, 10)).toISOString().slice(0, 10) !== value.slice(0, 10)
  )
    throw fail('INVALID_TIME', `${label}须为带时区的有效ISO时间。`);
  return Date.parse(value);
}
export function normalizeConditionalQuote(
  input: ConditionalQuoteInput,
  fail: LocalPaperError,
): ConditionalQuote {
  if (
    input.priceUnit !==
    (input.assetClass === 'OPTION' ? 'USD_PER_UNDERLYING_UNIT' : 'USD_PER_SHARE')
  )
    throw fail('UNKNOWN_PRICE_BASIS', '报价单位与资产类型不一致。');
  const cents = localMoneyCents(input.price, fail);
  if (cents <= 0) throw fail('INVALID_PRICE', '行情价格须为正数。');
  let contract: LocalOptionContract | null = null;
  if (input.assetClass === 'OPTION') {
    if (!input.contract) throw fail('UNVERIFIED_CONTRACT', '期权报价缺少完整合约。');
    contract = {
      ...input.contract,
      strike: localDollars(localMoneyCents(input.contract.strike, fail)),
    };
  } else if (input.contract !== undefined && input.contract !== null)
    throw fail('CONTRACT_MISMATCH', '股票报价不能附带期权合约。');
  return {
    symbol: input.symbol,
    assetClass: input.assetClass,
    currency: input.currency,
    priceUnit: input.priceUnit,
    contract,
    price: localDollars(cents),
    asOf: new Date(conditionalTime(input.asOf, '行情时间', fail)).toISOString(),
    source: input.source,
    synthetic: input.synthetic,
  };
}
export function matchingConditionalLeg(
  record: ConditionalRecord,
  quote: ConditionalQuote,
  fail: LocalPaperError,
): ConditionalLeg | undefined {
  const cents = localMoneyCents(quote.price, fail);
  return record.legs.find((leg) => {
    const trigger = localMoneyCents(leg.triggerPrice, fail);
    const rising = leg.type === 'STOP_LIMIT' ? leg.order.side === 'BUY' : leg.order.side === 'SELL';
    return rising ? cents >= trigger : cents <= trigger;
  });
}
