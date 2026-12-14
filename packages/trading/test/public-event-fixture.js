import { createProviders } from '../../infrastructure/src/read-providers.ts';
import { createTaskProviderPorts } from '../../infrastructure/src/task-capability-adapters.ts';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';

export const company = { symbol: 'AAA', cik: '0000000123' };
export const original = '0000000123-24-000080';
export const revision = '0000000123-24-000099';
export const sampleIndex = () => ({
  ...company,
  tickers: ['AAA'],
  name: 'Example issuer',
  filings: {
    recent: {
      form: ['8-K/A', '8-K', 'S-3'],
      filingDate: ['2024-03-08', '2024-01-18', '2024-01-05'],
      reportDate: ['2024-01-17', '2024-01-17', ''],
      acceptanceDateTime: [
        '2024-03-08T13:58:04.000Z',
        '2024-01-18T18:00:00.000Z',
        '2024-01-05T17:01:20.000Z',
      ],
      accessionNumber: [revision, original, '0000000123-24-000077'],
      items: ['1.05,7.01,9.01', '1.05,9.01', ''],
      primaryDocument: ['change.htm', 'original.htm', 'other.htm'],
      primaryDocDescription: ['8-K/A', 'Annual testing', 'S-3'],
    },
  },
});
export const title = 'Official &amp; public &#x41; &#66; &quot;test&quot;';
export function policySample(industry = false) {
  const path = industry ? 'bcreg' : 'monetary';
  const url = 'https://www.federalreserve.gov/newsevents/pressreleases/' + path + '20240508a.htm';
  const id = '<![CDATA[' + url + ']]>';
  return (
    '<?xml version="1.0" encoding="utf-8" ?>\n<rss version="2.0"><channel><title>FRB</title><link>https://www.federalreserve.gov/feeds/feeds.htm</link><description>Items</description><language>en</language>\n' +
    '<item><title>' +
    title +
    '</title><link>' +
    id +
    '</link><guid>' +
    id +
    '</guid><description><![CDATA[<p>untrusted</p>]]></description><category>' +
    (industry ? 'Banking and Consumer Regulatory Policy' : 'Monetary Policy') +
    '</category><pubDate>Wed, 8 May 2024 19:00:00 GMT</pubDate></item></channel></rss>'
  );
}
export const query = (categories = ['MACRO', 'INDUSTRY', 'COMPANY'], filter) => ({
  question: 'What changed?',
  publicEvents: {
    categories,
    ...(categories.includes('COMPANY') ? { company } : {}),
    ...(filter ? { filter } : {}),
  },
});
export const runTask = (market) =>
  createTradingTasks({ market, createId: () => 'example-events-01', now: () => Date.now() })
    .research_market;
export const ctx = { allowedScopes: ['market'] };
export function sources(override = {}) {
  const calls = [];
  const provider = createProviders(
    {
      sec: { enabled: true },
      federalreserve: { enabled: true },
      limits: { timeoutMs: 2500, minIntervalMs: 0, maxBytes: 500000 },
    },
    {
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), init });
        if (url.hostname === 'data.sec.gov') return Response.json(override.index ?? sampleIndex());
        if (url.pathname.includes('bcreg'))
          return new Response(override.industry ?? policySample(true));
        return new Response(override.macro ?? policySample());
      },
    },
  );
  const { market } = createTaskProviderPorts(provider);
  return { calls, provider, market, run: runTask(market) };
}
