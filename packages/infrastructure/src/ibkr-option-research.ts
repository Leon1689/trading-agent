import { observeIbkrOrderTypes } from './ibkr-rule-observation.ts';
import { z } from 'zod';
import { IbkrPaperAccountIdSchema } from '../../contracts/src/account-id.ts';
import {
  PaperSessionSchema,
  PaperSearchSchema,
  PaperStrikesSchema,
  PaperOptionsResultSchema,
} from '../../contracts/src/ibkr-paper.ts';
import {
  UsOptionListingSchema,
  ibkrOptionUnits,
  IbkrOptionQuerySchema,
  IbkrOptionReportSchema,
  type IbkrOptionReport,
} from '../../contracts/src/ibkr-option-research.ts';
import type { ProviderSettings } from '../../contracts/src/provider-settings.ts';
import { sameCandidateDecimal } from '../../domain/src/option-candidate-screen.ts';
import { delay, type ReadOnlyTransport } from './read-transport.ts';
import { reject } from './provider-values.ts';
import { parseQuotes, quoteData, type Terms, type WireQuote } from './ibkr-option-fields.ts';
const fields = '84,86,6509,7308,7309,7310,7311,7633,7638,7762';
const months = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
/** Only a host-selected PAPER account is allowed. This reader exposes no order methods,
 * regulatory snapshot flags or configurable URLs. Never assembles a quote from separate ticks. */
export async function readIbkrOptions(
  transport: Pick<ReadOnlyTransport, 'get'>,
  settings: ProviderSettings,
  accountId: string,
  raw: unknown,
  signal?: AbortSignal,
): Promise<IbkrOptionReport> {
  const query = IbkrOptionQuerySchema.parse(raw);
  if (
    settings.mode !== 'live' ||
    settings.ibkr?.paperOnly !== true ||
    settings.ibkr.accountIds.length !== 1 ||
    settings.ibkr.accountIds[0] !== accountId ||
    !IbkrPaperAccountIdSchema.safeParse(accountId).success
  )
    reject('ACCOUNT_SCOPE', 'IBKR PAPER read scope required.', 403);
  const get = (
    path: string,
    params: Record<string, string> = {},
  ): ReturnType<ReadOnlyTransport['get']> => {
    signal?.throwIfAborted();
    return transport.get('ibkr', path, params, {}, signal);
  };
  const session = async (): Promise<void> => {
    const live = PaperSessionSchema.parse(await get('/iserver/accounts'));
    if (
      !live.isPaper ||
      live.accounts.length !== 1 ||
      live.accounts[0] !== accountId ||
      live.selectedAccount !== accountId
    )
      reject('ACCOUNT_SCOPE', 'PAPER account changed.', 403);
  };
  await session();
  const search = PaperSearchSchema.parse(
    await get('/iserver/secdef/search', { symbol: query.symbol, secType: 'STK' }),
  );
  // US listed equities only. Identical tickers also occur on Canadian and Mexican exchanges.
  const matches = search.filter(
    (row) =>
      row.symbol === query.symbol &&
      UsOptionListingSchema.safeParse(row.description).success &&
      row.sections?.some((section) => section.secType === 'STK') &&
      row.sections.some((section) => section.secType === 'OPT' && section.months),
  );
  if (matches.length !== 1)
    reject('AMBIGUOUS_UNDERLYING', 'Expected one US options underlying.', 409);
  const stock = matches[0]!;
  const underlyingConid = String(stock.conid);
  const listed = [
    ...new Set(
      stock.sections
        ?.filter((x) => x.secType === 'OPT')
        .flatMap((x) => x.months?.split(';').filter(Boolean) ?? []) ?? [],
    ),
  ];
  if (
    !listed.length ||
    listed.length > 240 ||
    listed.some((v) => !/^(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\d{2}$/.test(v))
  )
    reject('UPSTREAM_SCHEMA', 'Invalid listed contract month.', 502);
  const result: IbkrOptionReport = {
    source: 'IBKR_PAPER',
    metricBasis: { ...ibkrOptionUnits },
    query,
    checkedAt: '',
    listing: UsOptionListingSchema.parse(stock.description),
    underlyingConid,
    months: listed,
    calls: [],
    puts: [],
    candidates: 0,
    contracts: [],
    truncated: false,
    orderSubmissionEnabled: false,
    regulatorySnapshot: false,
  };
  if (query.month) {
    if (!listed.includes(query.month))
      reject('MONTH_NOT_LISTED', 'IBKR did not list that month.', 400);
    const common = {
      conid: underlyingConid,
      secType: 'OPT',
      month: query.month,
      exchange: 'SMART',
    };
    const strikes = PaperStrikesSchema.parse(await get('/iserver/secdef/strikes', common));
    const list = (xs: number[] | undefined): string[] =>
      [...new Set(xs ?? [])].sort((a, b) => a - b).map(String);
    result.calls = list(strikes.call);
    result.puts = list(strikes.put);
    if (query.strike && query.right) {
      const strike = query.strike;
      const right = query.right === 'CALL' ? 'C' : 'P';
      if (
        !(right === 'C' ? result.calls : result.puts).some((s) => sameCandidateDecimal(s, strike))
      )
        reject('STRIKE_NOT_LISTED', 'Unlisted strike.', 400);
      const rows = PaperOptionsResultSchema.parse(
        await get('/iserver/secdef/info', { ...common, right, strike }),
      );
      const today = Date.parse(new Date().toISOString().slice(0, 10));
      const contracts = new Map<string, Terms>();
      for (const row of rows) {
        const date = row.maturityDate;
        if (
          !/^\d{8}$/.test(date) ||
          row.symbol !== query.symbol ||
          row.secType !== 'OPT' ||
          row.currency !== 'USD' ||
          row.right !== right ||
          !sameCandidateDecimal(String(row.strike), strike) ||
          !/^[1-9]\d{0,5}$/.test(String(row.multiplier))
        )
          reject('CONTRACT_MISMATCH', 'IBKR contract identity did not match the query.', 502);
        const expiration = z.iso
          .date()
          .parse(date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6));
        const contractMonth = months[Number(date.slice(4, 6)) - 1]! + date.slice(2, 4);
        const conid = String(row.conid);
        if (contractMonth !== query.month || contracts.has(conid))
          reject('CONTRACT_MISMATCH', 'Duplicate or wrong maturity.', 502);
        contracts.set(conid, {
          conid,
          expiration,
          calendarDays: (Date.parse(expiration) - today) / 86400000,
          right: query.right,
          strike,
          multiplier: String(row.multiplier),
          currency: 'USD',
        });
      }
      const eligible = [...contracts.values()]
        .filter(
          (term) =>
            term.calendarDays >= (query.minDays ?? 0) &&
            term.calendarDays <= (query.maxDays ?? 4000) &&
            (!query.expiration || query.expiration === term.expiration),
        )
        .sort((a, b) => a.expiration.localeCompare(b.expiration) || a.conid.localeCompare(b.conid));
      result.candidates = eligible.length;
      result.truncated = eligible.length > query.limit;
      const terms = eligible.slice(0, query.limit);
      if (terms.length) {
        const ids = new Set(terms.map((t) => t.conid));
        const fetchQuotes = async (): Promise<Map<string, WireQuote>> =>
          parseQuotes(
            await get('/iserver/marketdata/snapshot', { conids: [...ids].join(','), fields }),
            ids,
          );
        await fetchQuotes();
        await delay(2300, signal ?? new AbortController().signal);
        let quotes = await fetchQuotes();
        if (
          ![...quotes.values()].some(
            (row) => row['7638'] != null && row['84'] != null && row['86'] != null,
          )
        ) {
          await delay(2000, signal ?? new AbortController().signal);
          const refreshed = await fetchQuotes();
          if (refreshed.size) quotes = refreshed;
        }
        const now = Date.now();
        result.contracts = terms.map((t) => quoteData(quotes.get(t.conid), t, query, now));
      }
    }
  }
  if (query.rulesSide) {
    const option = query.month ? result.contracts[0] : undefined;
    if (query.month && (!option || result.candidates !== 1 || !query.expiration))
      reject('CONTRACT_MISMATCH', 'Choose one unambiguous expiration.', 409);
    const conid = option?.conid ?? underlyingConid;
    const side = query.rulesSide;
    const rawRules = await get('/iserver/contract/' + conid + '/info-and-rules', {
      isBuy: side === 'BUY' ? 'true' : 'false',
    });
    result.rules = observeIbkrOrderTypes(rawRules, {
      conid,
      side,
      accountId,
      symbol: query.symbol,
      ...(option ? { option } : {}),
    });
  }
  await session();
  signal?.throwIfAborted();
  result.checkedAt = new Date().toISOString();
  return IbkrOptionReportSchema.parse(result);
}
