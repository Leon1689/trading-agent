import type { LocalPaperPreview } from '../../domain/src/local-paper.ts';
import {
  conditionalTime,
  matchingConditionalLeg,
  normalizeConditionalQuote,
} from '../../domain/src/conditional-paper.ts';
import type {
  ConditionalInput,
  ConditionalLeg,
  ConditionalPorts,
  ConditionalQuoteInput,
  ConditionalRecord,
  ConditionalResult,
} from '../../domain/src/conditional-paper.ts';
import { localDollars, localMoneyCents } from '../../domain/src/local-paper.ts';
import type { LocalPaperOrder } from '../../domain/src/local-paper.ts';

/** Conditions evaluate local scenarios and create a fresh DRAFT; the service has no confirmation capability. */
export class ConditionalPaperService {
  private readonly ports: ConditionalPorts;
  constructor(ports: ConditionalPorts) {
    this.ports = ports;
  }
  create(input: ConditionalInput): ConditionalRecord {
    const { fail } = this.ports;
    const expires = conditionalTime(input.expiresAt, '规则截止时间', fail);
    if (expires <= this.ports.now()) throw fail('CONDITION_EXPIRED', '规则截止时间必须在未来。');
    if (input.legs.length !== (input.kind === 'OCO' ? 2 : 1))
      throw fail('INVALID_CONDITION', '单条件须有1个分支，OCO须有2个分支。');
    const legs: ConditionalLeg[] = input.legs.map((leg, index) => {
      const trigger = localMoneyCents(leg.triggerPrice, fail);
      if (trigger <= 0) throw fail('INVALID_PRICE', '触发价必须大于零。');
      const order = this.ports.drafts.validate(leg.order);
      if (order.accountId !== null) this.ports.accounts.require(order.accountId);
      if (order.assetClass === 'OPTION' && expires > Date.parse(order.contract.expiration))
        throw fail('INVALID_CONDITION', '条件截止时间不能晚于合约本地保守截止日。');
      return {
        id: `leg-${index + 1}`,
        type: leg.type,
        triggerPrice: localDollars(trigger),
        order,
        status: 'ARMED',
      };
    });
    const first = legs[0];
    if (!first) throw fail('INVALID_CONDITION', '规则缺少分支。');
    if (input.kind === 'OCO') {
      const second = legs[1];
      const stop = legs.find((leg) => leg.type === 'STOP_LIMIT');
      const take = legs.find((leg) => leg.type === 'TAKE_PROFIT_LIMIT');
      if (!second || !stop || !take) throw fail('INVALID_OCO', 'OCO须包含一个止损和一个止盈分支。');
      const identity = (
        order: LocalPaperOrder,
      ): Omit<LocalPaperOrder, 'limitPrice' | 'estimatedFees'> => {
        const { limitPrice: _price, estimatedFees: _fees, ...value } = order;
        return value;
      };
      if (
        first.order.positionEffect !== 'CLOSE' ||
        this.ports.digest(identity(first.order)) !== this.ports.digest(identity(second.order))
      )
        throw fail('INVALID_OCO', 'OCO仅用于同一标的、账户、方向和数量的平仓计划。');
      const low = localMoneyCents(stop.triggerPrice, fail);
      const high = localMoneyCents(take.triggerPrice, fail);
      if (!(first.order.side === 'SELL' ? low < high : high < low))
        throw fail('INVALID_OCO', '止损和止盈触发区间不能重叠。');
    }
    return this.ports.conditions.save(
      this.ports.newId(),
      {
        name: input.name.trim(),
        kind: input.kind,
        maxAgeMs: input.maxAgeMs,
        expiresAt: new Date(expires).toISOString(),
        symbol: first.order.symbol,
        assetClass: first.order.assetClass,
        currency: 'USD',
        priceUnit:
          first.order.assetClass === 'OPTION' ? 'USD_PER_UNDERLYING_UNIT' : 'USD_PER_SHARE',
        accountId: first.order.accountId,
        legs,
        status: 'ARMED',
        createdAt: new Date(this.ports.now()).toISOString(),
        mode: 'LOCAL_CONDITIONAL_PREVIEW',
        reservesResources: false,
        submitsOrder: false,
        requiresHumanConfirmation: true,
      },
      0,
    );
  }
  list(page: { limit: number; offset: number }): ConditionalRecord[] {
    return this.ports.conditions.list(page);
  }
  get(id: string): ConditionalRecord {
    return this.ports.conditions.require(id);
  }
  cancel(
    input: { id: string; revision: number },
    validate?: (record: ConditionalRecord) => void,
  ): ConditionalRecord {
    return this.ports.transaction(() => {
      const rule = this.get(input.id);
      if (rule.revision !== input.revision || rule.status !== 'ARMED')
        throw this.ports.fail('CONDITION_STATE', '规则已变更或不能取消。', 409);
      const record = this.ports.conditions.save(
        rule.id,
        {
          ...rule,
          status: 'CANCELLED',
          legs: rule.legs.map((leg) => ({ ...leg, status: 'CANCELLED' })),
          cancelledAt: new Date(this.ports.now()).toISOString(),
        },
        rule.revision,
      );
      validate?.(record);
      return record;
    });
  }
  evaluate(
    input: {
      id: string;
      revision: number;
      eventId: string;
      quote: ConditionalQuoteInput;
    },
    validate?: (result: ConditionalResult) => void,
  ): ConditionalResult {
    const quote = normalizeConditionalQuote(input.quote, this.ports.fail);
    const quoteTime = conditionalTime(quote.asOf, '行情时间', this.ports.fail);
    const eventKey = this.ports.digest([input.id, input.eventId]);
    const inputHash = this.ports.digest([input.id, input.eventId, quote]);
    return this.ports.transaction(() => {
      const previous = this.ports.evaluations.get(eventKey);
      if (previous) {
        if (previous.inputHash !== inputHash)
          throw this.ports.fail('EVENT_CONFLICT', '条件事件ID已用于不同内容。', 409);
        const repeated: ConditionalResult = {
          ...previous.result,
          repeated: true,
          confirmationTokenAvailable: false,
        };
        validate?.(repeated);
        return repeated;
      }
      const rule = this.get(input.id);
      if (rule.revision !== input.revision || rule.status !== 'ARMED')
        throw this.ports.fail('CONDITION_STATE', '规则已变更或不再等待触发。', 409);
      if (rule.symbol !== quote.symbol)
        throw this.ports.fail('SYMBOL_MISMATCH', '行情标的与规则不一致。');
      const first = rule.legs[0];
      if (
        !first ||
        first.order.assetClass !== quote.assetClass ||
        this.ports.digest(first.order.contract) !== this.ports.digest(quote.contract)
      )
        throw this.ports.fail(
          'CONTRACT_MISMATCH',
          '报价必须对应规则的同一资产类型及完整期权合约。',
        );
      if (quoteTime > this.ports.now() || this.ports.now() - quoteTime > rule.maxAgeMs)
        throw this.ports.fail('STALE_CONDITION_DATA', '行情是未来或已过期；本次未触发。');
      if (rule.lastQuote && Date.parse(rule.lastQuote.asOf) > quoteTime)
        throw this.ports.fail('OUT_OF_ORDER_QUOTE', '行情早于上次检查；本次未触发。');
      let result: ConditionalResult;
      if (Date.parse(rule.expiresAt) <= this.ports.now()) {
        const expired = this.ports.conditions.save(
          rule.id,
          {
            ...rule,
            status: 'EXPIRED',
            legs: rule.legs.map((leg) => ({ ...leg, status: 'EXPIRED' })),
            expiredAt: new Date(this.ports.now()).toISOString(),
          },
          rule.revision,
        );
        result = { condition: expired, matched: false, reason: 'EXPIRED', orderSubmitted: false };
      } else {
        const match = matchingConditionalLeg(rule, quote, this.ports.fail);
        const quoteAuthority = quote.synthetic
          ? 'SYNTHETIC_SCENARIO'
          : 'USER_REPORTED_QUOTE_UNVERIFIED';
        if (match) {
          const draft = this.ports.drafts.preview(match.order);
          const condition = this.ports.conditions.save(
            rule.id,
            {
              ...rule,
              status: 'TRIGGERED',
              legs: rule.legs.map((leg) => ({
                ...leg,
                status: leg.id === match.id ? 'TRIGGERED' : 'CANCELLED_BY_OCO',
              })),
              triggeredLegId: match.id,
              triggeredAt: new Date(this.ports.now()).toISOString(),
              triggerQuote: quote,
              lastEventId: input.eventId,
              draftId: draft.id,
            },
            rule.revision,
          );
          result = {
            condition,
            matched: true,
            draft,
            orderSubmitted: false,
            requiresHumanConfirmation: true,
            quoteAuthority,
          };
        } else {
          const condition = this.ports.conditions.save(
            rule.id,
            {
              ...rule,
              lastCheckedAt: new Date(this.ports.now()).toISOString(),
              lastQuote: quote,
              lastEventId: input.eventId,
            },
            rule.revision,
          );
          result = { condition, matched: false, orderSubmitted: false, quoteAuthority };
        }
      }
      let safeResult = result;
      if (result.draft && 'confirmationToken' in result.draft) {
        const { confirmationToken: _token, ...draft } = result.draft;
        safeResult = { ...result, draft };
      }
      this.ports.evaluations.create(eventKey, {
        inputHash,
        eventId: input.eventId,
        conditionId: rule.id,
        result: safeResult,
      });
      this.ports.audit.evaluated({
        conditionId: rule.id,
        matched: result.matched,
        eventId: input.eventId,
        synthetic: quote.synthetic,
      });
      validate?.(result);
      return result;
    });
  }
  previewTriggered(input: { id: string; revision: number }): {
    condition: ConditionalRecord;
    draft: LocalPaperPreview;
    requiresHumanConfirmation: boolean;
    orderSubmitted: boolean;
  } {
    return this.ports.transaction(() => {
      const rule = this.get(input.id);
      if (rule.revision !== input.revision || rule.status !== 'TRIGGERED')
        throw this.ports.fail('CONDITION_STATE', '规则版本已变化或尚未触发。', 409);
      const leg = rule.legs.find((item) => item.id === rule.triggeredLegId);
      if (!leg || !rule.draftId)
        throw this.ports.fail('CONDITION_RECORD_INVALID', '已触发规则缺少草稿或分支。', 409);
      const prior = this.ports.drafts.require(rule.draftId);
      if (!(prior.status === 'DRAFT' || (prior.status === 'CANCELLED' && !prior.acceptedAt)))
        throw this.ports.fail(
          'CONDITION_ALREADY_ACCEPTED',
          '之前的草稿已被接受，不能再次创建同一触发预览。',
          409,
        );
      const draft = this.ports.drafts.preview(leg.order);
      if (prior.status === 'DRAFT') this.ports.drafts.supersede(prior, draft.id);
      const condition = this.ports.conditions.save(
        rule.id,
        { ...rule, draftId: draft.id },
        rule.revision,
      );
      return { condition, draft, requiresHumanConfirmation: true, orderSubmitted: false };
    });
  }
}
