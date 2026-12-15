import { z } from 'zod';
import type { InactiveOrderDetail } from '../../domain/src/order-monitor.ts';
import { orderReceiptQuantities } from '../../domain/src/order-receipt-quantities.ts';
import type { OrderGateway, MissingOrderObservation } from '../../domain/src/order-state.ts';
import { assertTrading as requireThat, TradingError } from '../../domain/src/trading-error.ts';
import { createConversionGateway } from './ibkr-conversion.ts';
import { IbkrPaperTransport } from './ibkr-paper-transport.ts';
import {
  PaperAccountSchema,
  PaperOrderIdSchema,
  PaperReplyIdSchema,
  ClientOrderIdSchema,
  PaperOrderSchema,
  PaperOptionsSchema,
  PaperSessionSchema,
  PaperSearchSchema,
  PaperStrikesSchema,
  PaperOptionsResultSchema,
  PaperInstrumentSchema,
  PaperPortfolioAccountsSchema,
  PaperPositionsSchema,
  PaperOrdersSchema,
  PaperInactiveDetailSchema,
  PaperSeparateStatusSchema,
  PaperQuotesSchema,
  PaperWhatIfSchema,
} from '../../contracts/src/ibkr-paper.ts';
import { inspectPaperOrder } from './ibkr-amendment.ts';
import {
  AmendmentTermsSchema,
  AmendmentEstimateSchema,
} from '../../contracts/src/paper-amendment.ts';
import type {
  AmendmentTerms,
  AmendmentSnapshot,
  AmendmentEstimate,
} from '../../contracts/src/paper-amendment.ts';
import type { PaperOrder } from '../../contracts/src/ibkr-paper.ts';
import { PreviewFeeSchema } from '../../contracts/src/order-resources.ts';
import type { PaperPosition } from '../../contracts/src/ibkr-paper.ts';
function parse<T>(
  schema: z.ZodType<T>,
  value: unknown,
  code = 'IBKR_SCHEMA',
  message = '券商响应格式不符。',
  status = 502,
): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new TradingError(code, message, status);
  return result.data;
}
const text = (value: string | undefined): string | null =>
  typeof value === 'string' ? value.slice(0, 4000) : null;
/** Paper gateway methods are reachable only through trusted application ports. */
export class IbkrPaperGateway extends IbkrPaperTransport implements OrderGateway {
  readonly conversion = createConversionGateway(this);
  private async previewQuote(
    conid: number,
    signal?: AbortSignal,
  ): Promise<ReturnType<typeof PaperQuotesSchema.parse>> {
    const quote = parse(
      PaperQuotesSchema,
      await this.request('GET', '/iserver/marketdata/snapshot', {
        query: { conids: conid, fields: '31,84,86,6509' },
        signal,
      }),
    );
    requireThat(
      quote.length === 1 && Number(quote[0]?.conid) === conid,
      'CONTRACT_MISMATCH',
      '行情快照合约不匹配。',
      409,
    );
    return quote;
  }
  async session(
    accountId: string,
    signal?: AbortSignal,
  ): Promise<{ accountId: string; isPaper: boolean; checkedAt: string }> {
    parse(PaperAccountSchema, accountId, 'EXECUTION_ACCOUNT_DENIED', '模拟账户无效。', 403);
    requireThat(
      this.config?.accountIds.includes(accountId),
      'EXECUTION_ACCOUNT_DENIED',
      '账户不在独立的模拟执行白名单。',
      403,
    );
    const a = parse(PaperSessionSchema, await this.request('GET', '/iserver/accounts', { signal }));
    requireThat(
      a.isPaper === true &&
        Array.isArray(a.accounts) &&
        (!this.config?.requireSingleAccount || a.accounts.length === 1) &&
        a.accounts.includes(accountId) &&
        a.selectedAccount === accountId,
      'IBKR_PAPER_SESSION_REQUIRED',
      '必须登录并选中指定的IBKR模拟账户；实盘、未知环境或其他账户拒绝提交。',
      403,
    );
    return { accountId, isPaper: true, checkedAt: new Date(this.now()).toISOString() };
  }
  async search(symbol: string, signal?: AbortSignal): Promise<BrokerContractSearch> {
    requireThat(/^[A-Z][A-Z0-9.\-]{0,23}$/.test(symbol), 'INVALID_SYMBOL', '请提供精确标的代码。');
    const rows = parse(
      PaperSearchSchema,
      await this.request('GET', '/iserver/secdef/search', {
        query: { symbol, secType: 'STK' },
        signal,
      }),
    );
    requireThat(Array.isArray(rows), 'IBKR_SCHEMA', '合约搜索响应无效。', 502);
    return rows.slice(0, 100).map((x) => ({
      conid: x.conid,
      symbol: x.symbol,
      description: x.description,
      companyName: x.companyName,
      sections: x.sections,
    }));
  }
  async options(raw: unknown, signal?: AbortSignal): Promise<BrokerOptionLookup> {
    const a = parse(PaperOptionsSchema, raw, 'INVALID_CONTRACT', '期权查询参数无效。', 400);
    requireThat(
      Number.isSafeInteger(a.underlyingConid) &&
        a.underlyingConid > 0 &&
        /^[A-Z]{3}\d{2}$/.test(a.month),
      'INVALID_CONTRACT',
      '标的合约及月份无效。',
    );
    const candidates = await this.search(a.symbol, signal);
    requireThat(
      candidates.some((x) => Number(x.conid) === a.underlyingConid && x.symbol === a.symbol),
      'CONTRACT_MISMATCH',
      '标的合约不匹配。',
    );
    const query = { conid: a.underlyingConid, secType: 'OPT', month: a.month, exchange: 'SMART' };
    const strikes = parse(
      PaperStrikesSchema,
      await this.request('GET', '/iserver/secdef/strikes', { query, signal }),
    );
    if (a.strike === undefined) return { strikes };
    requireThat(
      (a.right === 'CALL' || a.right === 'PUT') &&
        /^\d+(\.\d{1,4})?$/.test(a.strike) &&
        Number(a.strike) > 0,
      'INVALID_CONTRACT',
      '需要明确期权方向及行权价。',
    );
    const rows = parse(
      PaperOptionsResultSchema,
      await this.request('GET', '/iserver/secdef/info', {
        query: { ...query, strike: a.strike, right: a.right === 'CALL' ? 'C' : 'P' },
        signal,
      }),
    );
    requireThat(Array.isArray(rows), 'IBKR_SCHEMA', '期权合约响应无效。', 502);
    return {
      contracts: rows.map((x) => ({
        conid: x.conid,
        symbol: x.symbol,
        secType: x.secType,
        maturityDate: x.maturityDate,
        right: x.right,
        strike: x.strike,
        multiplier: x.multiplier,
        currency: x.currency,
        tradingClass: x.tradingClass,
      })),
    };
  }
  async instrument(raw: unknown, signal?: AbortSignal): Promise<BrokerInstrument> {
    const f = parse(PaperOrderSchema, raw, 'INVALID_ORDER', '订单字段尚未完整或无效。', 400);
    const x = parse(
      PaperInstrumentSchema,
      await this.request('GET', `/iserver/contract/${f.conid}/info-and-rules`, {
        query: { isBuy: f.side === 'BUY' },
        signal,
      }),
    );
    requireThat(
      Number(x.con_id) === f.conid &&
        x.symbol === f.symbol &&
        x.currency === f.currency &&
        x.instrument_type === (f.assetClass === 'STOCK' ? 'STK' : 'OPT'),
      'CONTRACT_MISMATCH',
      '券商合约与需求的标的、类型或币种不一致。',
      409,
    );
    if (f.assetClass === 'OPTION') {
      // OCC symbol independently binds expiry/right/strike; multiplier comes from broker metadata.
      const occ = String(x.local_symbol ?? '').match(/^([A-Z0-9. ]{1,6})\s*(\d{6})([CP])(\d{8})$/);
      requireThat(
        occ &&
          occ[2] &&
          occ[3] &&
          occ[4] &&
          `20${occ[2].slice(0, 2)}-${occ[2].slice(2, 4)}-${occ[2].slice(4, 6)}` === f.expiration &&
          occ[3] === (f.right === 'CALL' ? 'C' : 'P') &&
          Number(occ[4]) / 1000 === Number(f.strike) &&
          Number(x.multiplier) === f.multiplier,
        'CONTRACT_MISMATCH',
        '期权日期、方向、行权价或乘数无法与券商合约核对。',
        409,
      );
    }
    return {
      conid: f.conid,
      symbol: x.symbol,
      localSymbol: x.local_symbol,
      assetClass: f.assetClass,
      currency: x.currency,
      multiplier: f.assetClass === 'STOCK' ? 1 : Number(x.multiplier),
      description: x.company_name,
      brokerMetadata: true,
    };
  }
  payload(raw: unknown, clientOrderId: string): BrokerOrderPayload {
    const f = parse(PaperOrderSchema, raw, 'INVALID_ORDER', '订单字段尚未完整或无效。', 400);
    parse(ClientOrderIdSchema, clientOrderId, 'INVALID_ORDER', '订单客户端标识无效。', 400);
    return {
      acctId: f.accountId,
      conid: f.conid,
      secType: `${f.conid}:${f.assetClass === 'STOCK' ? 'STK' : 'OPT'}`,
      cOID: clientOrderId,
      orderType: 'LMT',
      side: f.side,
      tif: f.timeInForce,
      quantity: f.quantity,
      price: Number(f.limitPrice),
      outsideRTH: false,
    };
  }
  private async positionQuantity(f: PaperOrder, signal?: AbortSignal): Promise<number> {
    // Position effect is local intent: IBKR nets quantities, so check it explicitly before writing.
    const accounts = parse(
      PaperPortfolioAccountsSchema,
      await this.request('GET', '/portfolio/accounts', { signal }),
    );
    requireThat(
      Array.isArray(accounts) &&
        (!this.config?.requireSingleAccount || accounts.length === 1) &&
        accounts.some(
          (a) => (a.accountId ?? a.id) === f.accountId && (!a.id || a.id === f.accountId),
        ),
      'IBKR_POSITION_UNAVAILABLE',
      '无法核对账户持仓范围。',
      409,
    );
    const positions: PaperPosition[] = [];
    let complete = false;
    for (let page = 0; page < 100; page++) {
      const part = parse(
        PaperPositionsSchema,
        await this.request('GET', `/portfolio/${f.accountId}/positions/${page}`, {
          signal,
        }),
      );
      requireThat(
        Array.isArray(part) && part.every((x) => !x.acctId || x.acctId === f.accountId),
        'IBKR_POSITION_UNAVAILABLE',
        '持仓分页格式或账户不符。',
        409,
      );
      positions.push(...part);
      if (part.length < 100) {
        complete = true;
        break;
      }
    }
    requireThat(complete, 'IBKR_POSITION_UNAVAILABLE', '持仓不完整，不能验证开平仓。', 409);
    const rows = positions.filter((x) => Number(x.conid) === f.conid);
    requireThat(rows.length <= 1, 'IBKR_POSITION_UNAVAILABLE', '合约持仓存在重复。', 409);
    const qty = rows.length ? Number(rows[0]?.position) : 0;
    requireThat(Number.isFinite(qty), 'IBKR_POSITION_UNAVAILABLE', '持仓数量未知。', 409);

    return qty;
  }
  private amendmentTerms(raw: unknown): AmendmentTerms {
    const t = parse(AmendmentTermsSchema, raw, 'AMENDMENT_TERMS', '原单改价信息无效。', 400);
    requireThat(
      this.config?.amendmentAccountIds?.includes(t.fields.accountId),
      'AMENDMENT_DISABLED',
      '此模拟账户未启用原单改价。',
      403,
    );
    return t;
  }
  async inspectAmendment(raw: unknown, signal?: AbortSignal): Promise<AmendmentSnapshot> {
    const terms = this.amendmentTerms(raw);
    await this.session(terms.fields.accountId, signal);
    return inspectPaperOrder(this, terms, signal);
  }
  async estimateAmendment(
    raw: unknown,
    previewId: string,
    signal?: AbortSignal,
  ): Promise<AmendmentEstimate> {
    const terms = this.amendmentTerms(raw);
    const f = { ...terms.fields, limitPrice: terms.targetLimit };
    await this.session(f.accountId, signal);
    await this.instrument(f, signal);
    const qty = await this.positionQuantity(f, signal);
    requireThat(
      Number.isSafeInteger(qty) && qty >= 0 && (f.side === 'BUY' || qty >= f.quantity),
      'AMENDMENT_POSITION',
      '无法核对改单后的持仓覆盖。',
      409,
    );
    await this.previewQuote(f.conid, signal);
    const whatIf = parse(
      PaperWhatIfSchema,
      await this.request('POST', '/iserver/account/' + f.accountId + '/orders/whatif', {
        body: { orders: [this.payload(f, previewId)] },
        signal,
      }),
    );
    const fee = PreviewFeeSchema.safeParse({ whatIf });
    requireThat(!whatIf.error && fee.success, 'AMENDMENT_FEES', '无法确认预估佣金。', 409);
    const [whole = '0', fraction = ''] = fee.data.whatIf.amount.commission.split('.');
    const feeMinor = String(
      BigInt(whole) * 100n + (BigInt(fraction.padEnd(6, '0')) + 9999n) / 10000n,
    );
    return AmendmentEstimateSchema.parse({
      feeMinor,
      position: qty,
      observedAt: new Date(this.now()).toISOString(),
      warning: whatIf.warn?.trim() || null,
    });
  }
  async modifyPrice(raw: unknown, signal?: AbortSignal, guard?: () => void): Promise<unknown> {
    const terms = this.amendmentTerms(raw);
    const f = { ...terms.fields, limitPrice: terms.targetLimit };
    await this.session(f.accountId, signal);
    return this.request(
      'POST',
      '/iserver/account/' + f.accountId + '/order/' + terms.brokerOrderId,
      { body: this.payload(f, terms.clientOrderId), signal, guard },
    );
  }
  private async currentOrders(
    accountId: string,
    signal?: AbortSignal,
  ): Promise<z.infer<typeof PaperOrdersSchema>> {
    const read = async (force: boolean): Promise<z.infer<typeof PaperOrdersSchema>> =>
      parse(
        PaperOrdersSchema,
        await this.request('GET', '/iserver/account/orders', {
          query: { accountId, force },
          signal,
        }),
      );
    // IBKR can return an empty array as it clears the order cache, even with snapshot=true.
    // Read the repopulated cache once, respecting the transport pace. Never replay a write.
    const first = await read(true);
    return first.orders.length === 0 ? read(false) : first;
  }
  async positionEffect(
    raw: unknown,
    signal?: AbortSignal,
  ): Promise<{ position: number; observedAt: string; atomic: boolean }> {
    const f = parse(PaperOrderSchema, raw, 'INVALID_ORDER', '订单字段尚未完整或无效。', 400);
    const qty = await this.positionQuantity(f, signal);
    const orders = await this.currentOrders(f.accountId, signal);
    requireThat(
      orders.snapshot === true &&
        Array.isArray(orders.orders) &&
        orders.orders.every((o) => {
          const ids = [o.account, o.acct, o.accountId].filter((v) => v !== undefined);
          return (
            ids[0] &&
            ids.every((v) => v === ids[0]) &&
            (ids[0] !== f.accountId || (o.conid !== undefined && !!o.status))
          );
        }),
      'IBKR_POSITION_UNAVAILABLE',
      '当前挂单快照不完整。',
      409,
    );
    requireThat(
      !orders.orders.some(
        (o) =>
          (o.account ?? o.acct ?? o.accountId) === f.accountId &&
          Number(o.conid) === f.conid &&
          !['Filled', 'Cancelled', 'Canceled'].includes(o.status ?? ''),
      ),
      'POSITION_ORDER_CONFLICT',
      '同合约已有挂单，请先核对，避免重复占用。',
      409,
    );
    const sign = f.side === 'BUY' ? 1 : -1;
    if (f.positionEffect === 'CLOSE')
      requireThat(
        qty * sign < 0 && Math.abs(qty) >= f.quantity,
        'CLOSE_COVERAGE',
        '券商可见持仓无法覆盖本次平仓数量。',
        409,
      );
    else
      requireThat(
        qty === 0 || qty * sign > 0,
        'POSITION_EFFECT',
        '已有反向持仓，请明确平仓；不能把净额操作误标为开仓。',
        409,
      );
    return { position: qty, observedAt: new Date(this.now()).toISOString(), atomic: false };
  }
  async preview(raw: unknown, clientOrderId: string, signal?: AbortSignal): Promise<BrokerPreview> {
    const f = parse(PaperOrderSchema, raw, 'INVALID_ORDER', '订单字段尚未完整或无效。', 400);
    parse(ClientOrderIdSchema, clientOrderId, 'INVALID_ORDER', '订单客户端标识无效。', 400);
    const session = await this.session(f.accountId, signal);
    const instrument = await this.instrument(f, signal);
    const position = await this.positionEffect(f, signal);
    const quote = await this.previewQuote(f.conid, signal);
    const whatIf = parse(
      PaperWhatIfSchema,
      await this.request('POST', `/iserver/account/${f.accountId}/orders/whatif`, {
        body: { orders: [this.payload(f, clientOrderId)] },
        signal,
      }),
    );
    requireThat(
      !whatIf.error && whatIf.amount !== undefined,
      'IBKR_PREVIEW_REJECTED',
      'IBKR未返回可用订单预览，请核对账户、权限及订单。',
      409,
    );
    return {
      session,
      instrument,
      position,
      quote: quote.map((x) => ({
        conid: x.conid,
        last: x['31'],
        bid: x['84'],
        ask: x['86'],
        marketDataAvailability: x['6509'],
        updated: x._updated,
      })),
      whatIf: {
        amount: whatIf.amount,
        initial: whatIf.initial,
        maintenance: whatIf.maintenance,
        equity: whatIf.equity,
        position: whatIf.position,
        warn: text(whatIf.warn),
      },
      receivedAt: new Date(this.now()).toISOString(),
    };
  }
  submit(raw: unknown, id: string, signal?: AbortSignal): Promise<unknown> {
    const f = parse(PaperOrderSchema, raw, 'INVALID_ORDER', '订单字段尚未完整或无效。', 400);
    return this.request('POST', `/iserver/account/${f.accountId}/orders`, {
      body: { orders: [this.payload(f, id)] },
      signal,
    });
  }
  reply(
    id: string,
    confirmed: boolean,
    signal?: AbortSignal,
    guard?: () => void,
  ): Promise<unknown> {
    parse(PaperReplyIdSchema, id);
    parse(z.boolean(), confirmed);
    requireThat(/^[A-Za-z0-9-]{1,100}$/.test(id), 'IBKR_SCHEMA', '券商警告编号无效。');
    return this.request('POST', `/iserver/reply/${id}`, { body: { confirmed }, signal, guard });
  }
  cancel(accountId: string, id: string, signal?: AbortSignal): Promise<unknown> {
    parse(PaperAccountSchema, accountId, 'EXECUTION_ACCOUNT_DENIED', '模拟账户无效。', 403);
    parse(PaperOrderIdSchema, id);
    requireThat(/^\d{1,30}$/.test(String(id)), 'IBKR_SCHEMA', '券商订单编号无效。');
    return this.request('DELETE', `/iserver/account/${accountId}/order/${id}`, { signal });
  }
  private async inactiveDetail(
    f: PaperOrder,
    row: z.infer<typeof PaperOrdersSchema>['orders'][number],
    signal?: AbortSignal,
  ): Promise<InactiveOrderDetail> {
    const id = String(row.orderId);
    if (
      !/^[1-9]\d{0,29}$/.test(id) ||
      row.filledQuantity == null ||
      row.remainingQuantity == null ||
      !orderReceiptQuantities({ fields: f, receipt: { ...row, snapshot: true } }).consistent
    )
      return { kind: 'MISMATCH' };
    let value: unknown;
    try {
      value = await this.request('GET', '/iserver/account/order/status/' + id, { signal });
    } catch (error) {
      if (signal?.aborted) throw error;
      return { kind: 'UNAVAILABLE' };
    }
    const d = PaperInactiveDetailSchema.safeParse(value).data;
    if (
      !d ||
      d.account !== f.accountId ||
      d.order_id !== id ||
      Number(d.conid) !== f.conid ||
      d.symbol !== f.symbol ||
      (d.side !== f.side && d.side !== f.side[0]) ||
      d.sec_type !== (f.assetClass === 'STOCK' ? 'STK' : 'OPT') ||
      !/^\d+(?:\.0+)?$/.test(d.total_size) ||
      Number(d.total_size) !== f.quantity ||
      !orderReceiptQuantities({
        fields: f,
        receipt: {
          status: d.order_status,
          snapshot: true,
          filledQuantity: d.cum_fill,
          remainingQuantity: d.size,
        },
      }).consistent ||
      Number(d.cum_fill) !== Number(row.filledQuantity) ||
      Number(d.size) !== Number(row.remainingQuantity)
    )
      return { kind: 'MISMATCH' };
    const tif = row.timeInForce;
    return {
      kind: 'MATCHED',
      notSubmitted: d.order_status_description?.trim() === 'Order Not Submitted',
      cannotCancel: d.cannot_cancel_order ?? null,
      listTif: tif === 'DAY' || tif === 'GTC' || tif === 'CLOSE' ? tif : null,
      detailTif: d.tif ?? null,
    };
  }
  private async separateStatus(
    f: PaperOrder,
    clientOrderId: string,
    id: string,
    signal?: AbortSignal,
  ): Promise<MissingOrderObservation> {
    let response: unknown;
    try {
      response = await this.request('GET', '/iserver/account/order/status/' + id, { signal });
    } catch (error) {
      if (signal?.aborted) throw error;
      return { lookupMiss: { kind: 'UNAVAILABLE' } };
    }
    const d = PaperSeparateStatusSchema.safeParse(response).data;
    if (
      !d ||
      d.order_id !== id ||
      d.account !== f.accountId ||
      [d.accountId, d.acctId, d.acct].some((a) => a != null && a !== f.accountId) ||
      (d.order_ref != null && d.order_ref !== clientOrderId) ||
      Number(d.conid) !== f.conid ||
      d.symbol !== f.symbol ||
      d.sec_type !== (f.assetClass === 'STOCK' ? 'STK' : 'OPT') ||
      (d.side !== f.side && d.side !== f.side[0]) ||
      !/^\d+(?:\.0+)?$/.test(d.total_size) ||
      Number(d.total_size) !== f.quantity ||
      !orderReceiptQuantities({
        fields: f,
        receipt: {
          status: d.order_status,
          snapshot: true,
          filledQuantity: d.cum_fill,
          remainingQuantity: d.size,
        },
      }).consistent
    )
      return { lookupMiss: { kind: 'UNVERIFIED' } };
    // Do not turn the single-order status into a fill, a release or a working order.
    return { lookupMiss: { kind: 'DETAIL_ONLY', status: d.order_status } };
  }
  async find(
    raw: unknown,
    clientOrderId: string,
    brokerOrderId: string | undefined,
    signal?: AbortSignal,
  ): Promise<BrokerOrderObservation> {
    const f = parse(PaperOrderSchema, raw, 'INVALID_ORDER', '订单字段尚未完整或无效。', 400);
    parse(ClientOrderIdSchema, clientOrderId);
    if (brokerOrderId !== undefined) parse(PaperOrderIdSchema, brokerOrderId);
    await this.session(f.accountId, signal);
    const x = await this.currentOrders(f.accountId, signal);
    const rows = x.orders.filter((o) => {
      const sameId = brokerOrderId !== undefined && String(o.orderId) === brokerOrderId;
      const sameRef = o.order_ref === clientOrderId;
      if (!sameId && !sameRef) return false;
      const accounts = [o.account, o.acct, o.accountId].filter((a) => a !== undefined);
      requireThat(
        accounts[0] && accounts.every((a) => a === accounts[0]),
        'IBKR_RECONCILIATION',
        '券商回执的账户标识缺失或不一致。',
        409,
      );
      if (accounts[0] !== f.accountId) return false;
      requireThat(
        (brokerOrderId === undefined || sameId) && (o.order_ref === undefined || sameRef),
        'IBKR_RECONCILIATION',
        '券商订单编号和客户引用指向不同记录，请核对原单。',
        409,
      );
      return true;
    });
    requireThat(rows.length <= 1, 'IBKR_RECONCILIATION', '发现多个相同订单标识，需人工核对。', 409);
    const o = rows[0];
    if (!o) {
      // A detached detail read is limited to our saved positive id. A conflicting
      // account/ref in the list must never redirect the request to another order.
      if (
        x.snapshot !== true ||
        !brokerOrderId ||
        !/^[1-9]\d{0,29}$/.test(brokerOrderId) ||
        !this.config?.amendmentAccountIds?.includes(f.accountId) ||
        x.orders.some(
          (row) => String(row.orderId) === brokerOrderId || row.order_ref === clientOrderId,
        )
      )
        return null;
      return this.separateStatus(f, clientOrderId, brokerOrderId, signal);
    }
    requireThat(
      Number(o.conid) === f.conid &&
        o.side === f.side &&
        /^[1-9]\d*(?:\.0+)?$/.test(String(o.totalSize)) &&
        Number(o.totalSize) === f.quantity,
      'IBKR_RECONCILIATION',
      '券商订单与保存需求不匹配。',
      409,
    );
    requireThat(
      PaperOrderIdSchema.safeParse(o.orderId).success &&
        typeof o.status === 'string' &&
        o.status.length <= 100,
      'IBKR_SCHEMA',
      '券商订单标识或状态无效。',
      502,
    );
    for (const key of ['filledQuantity', 'remainingQuantity'] as const)
      if (o[key] !== undefined && o[key] !== null)
        requireThat(
          /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(String(o[key])) &&
            Number.isFinite(Number(o[key])) &&
            Number(o[key]) <= f.quantity,
          'IBKR_RECONCILIATION',
          '券商成交数量超出需求，需人工核对。',
          409,
        );
    if (o.status === 'Filled')
      requireThat(
        Number(o.filledQuantity) === f.quantity &&
          o.remainingQuantity !== null &&
          o.remainingQuantity !== undefined &&
          Number(o.remainingQuantity) === 0,
        'IBKR_RECONCILIATION',
        'Filled回执缺少一致的成交数量。',
        409,
      );
    const inactiveDetail =
      o.status === 'Inactive' &&
      x.snapshot === true &&
      this.config?.amendmentAccountIds?.includes(f.accountId)
        ? await this.inactiveDetail(f, o, signal)
        : undefined;
    return {
      ...(inactiveDetail ? { inactiveDetail } : {}),
      orderId: String(o.orderId),
      status: o.status,
      filledQuantity: o.filledQuantity,
      remainingQuantity: o.remainingQuantity,
      avgPrice: o.avgPrice,
      snapshot: x.snapshot === true,
      observedAt: new Date(this.now()).toISOString(),
    };
  }
}

export type BrokerContractSearch = {
  conid: string | number;
  symbol: string;
  description: string | undefined;
  companyName: string | undefined;
  sections: { secType: string; months?: string | undefined }[] | undefined;
}[];

export type BrokerOptionLookup =
  | { strikes: { call?: number[] | undefined; put?: number[] | undefined }; contracts?: undefined }
  | {
      contracts: {
        conid: string | number;
        symbol: string;
        secType: string;
        maturityDate: string;
        right: string;
        strike: string | number;
        multiplier: string | number;
        currency: string;
        tradingClass: string | undefined;
      }[];
      strikes?: undefined;
    };

export type BrokerInstrument = {
  conid: number;
  symbol: string;
  localSymbol: string | undefined;
  assetClass: 'STOCK' | 'OPTION';
  currency: 'USD';
  multiplier: number;
  description: string | undefined;
  brokerMetadata: boolean;
};

export type BrokerOrderPayload = {
  acctId: string;
  conid: number;
  secType: string;
  cOID: string;
  orderType: string;
  side: 'BUY' | 'SELL';
  tif: 'DAY' | 'GTC';
  quantity: number;
  price: number;
  outsideRTH: boolean;
};

export type BrokerPreview = {
  session: { accountId: string; isPaper: boolean; checkedAt: string };
  instrument: BrokerInstrument;
  position: { position: number; observedAt: string; atomic: boolean };
  quote: {
    conid: string | number;
    last: string | number | undefined;
    bid: string | number | undefined;
    ask: string | number | undefined;
    marketDataAvailability: string | number | undefined;
    updated: string | number | undefined;
  }[];
  whatIf: {
    amount: Record<string, z.core.util.JSONType>;
    initial: z.core.util.JSONType | undefined;
    maintenance: z.core.util.JSONType | undefined;
    equity: z.core.util.JSONType | undefined;
    position: z.core.util.JSONType | undefined;
    warn: string | null;
  };
  receivedAt: string;
};

export type BrokerOrderObservation =
  | MissingOrderObservation
  | {
      inactiveDetail?: InactiveOrderDetail;
      orderId: string;
      status: string;
      filledQuantity: string | number | null | undefined;
      remainingQuantity: string | number | null | undefined;
      avgPrice: string | number | null | undefined;
      snapshot: boolean;
      observedAt: string;
    }
  | null;
