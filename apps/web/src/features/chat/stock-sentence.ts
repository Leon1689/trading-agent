// Local form convenience only. Recognize the entire sentence or leave the form untouched.
type StockTerms = {
  symbol: string;
  side: 'BUY' | 'SELL';
  positionEffect: 'OPEN' | 'CLOSE';
  quantity: string;
  limitPrice: string;
  timeInForce: 'DAY' | 'GTC';
  conid: '';
};
const chinese =
  /^(买入开仓|買入開倉|卖出平仓|賣出平倉) +([^,，]+)[ ]*[,，] *限[价價] *([0-9.]+) *美元 *[,，] *(当日有效|當日有效|撤销前有效|撤銷前有效|DAY|GTC)[。.]?$/;
const english =
  /^(buy to open|sell to close) +([0-9]+) +shares? of +([A-Za-z.-]+) *, *limit USD +([0-9.]+) *, *(DAY|GTC)[.]?$/i;
export function parseStockSentence(raw: unknown): StockTerms | null {
  if (typeof raw !== 'string' || raw.length > 200 || /[\r\n]/.test(raw)) return null;
  const line = raw.replace(/^ +| +$/g, '');
  const zh = chinese.exec(line);
  const en = english.exec(line);
  const nameFirst = zh && /^([A-Za-z.-]+) +([0-9]+) *股 *$/.exec(zh[2]!);
  const countFirst = zh && /^([0-9]+) *股 +([A-Za-z.-]+) *$/.exec(zh[2]!);
  const quantity = nameFirst?.[2] ?? countFirst?.[1] ?? en?.[2];
  const symbol = (nameFirst?.[1] ?? countFirst?.[2] ?? en?.[3])?.toUpperCase();
  const limitPrice = zh?.[3] ?? en?.[4];
  const tif = (zh?.[4] ?? en?.[5])?.toUpperCase();
  if (
    !symbol ||
    !/^[A-Z]{1,6}(?:[.-][A-Z])?$/.test(symbol) ||
    !quantity ||
    !/^[1-9]\d{0,6}$/.test(quantity) ||
    Number(quantity) > 1000000 ||
    !limitPrice ||
    !/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(limitPrice) ||
    !/[1-9]/.test(limitPrice) ||
    !tif
  )
    return null;
  const buy = zh
    ? ['买入开仓', '買入開倉'].includes(zh[1]!)
    : en?.[1]?.toLowerCase() === 'buy to open';
  return {
    symbol,
    quantity,
    limitPrice,
    side: buy ? 'BUY' : 'SELL',
    positionEffect: buy ? 'OPEN' : 'CLOSE',
    timeInForce: ['DAY', '当日有效', '當日有效'].includes(tif) ? 'DAY' : 'GTC',
    conid: '',
  };
}
