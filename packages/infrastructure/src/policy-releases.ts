import { PolicyItemSchema, policySources } from '../../contracts/src/public-events.ts';
import type { ProviderJson } from '../../contracts/src/read-transport.ts';

/** Intentionally tiny reader for the two Board feeds. Only the observed flat
 * RSS 2.0 vocabulary, UTF-8, text, CDATA and built-in entities are accepted.
 * No document types, external resolution, nested HTML, or trailing markup. */
function bad(): never {
  throw new Error('Invalid policy release feed');
}
function plain(raw: string): string {
  const result = raw.replace(/&([^&;]{1,16});|&/g, (_all, code: string | undefined) => {
    if (code === 'amp') return '&';
    if (code === 'lt') return '<';
    if (code === 'gt') return '>';
    if (code === 'quot') return '"';
    if (code === 'apos') return "'";
    if (!code || !/^#(?:\d{1,7}|x[\da-fA-F]{1,6})$/.test(code)) return bad();
    const n = code[1] === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    if (n < 32 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff) || n === 65534 || n === 65535)
      return bad();
    return String.fromCodePoint(n);
  });
  if (raw.includes(']]>')) return bad();
  return result;
}

function gmt(source: string): string {
  const parts =
    /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat), (\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4}) (\d\d:\d\d:\d\d) GMT$/.exec(
      source,
    );
  if (!parts || !parts[2]) return bad();
  const canonical =
    parts[1] +
    ', ' +
    parts[2].padStart(2, '0') +
    ' ' +
    parts[3] +
    ' ' +
    parts[4] +
    ' ' +
    parts[5] +
    ' GMT';
  const when = new Date(canonical);
  if (when.toUTCString() !== canonical) return bad();
  return when.toISOString();
}

export function policyReleases(bytes: Uint8Array, path: string): ProviderJson {
  if (bytes.byteLength > 524288) return bad();
  const src = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const selected = Object.values(policySources).find((s) => s.path === path);
  if (!selected || src.includes('<!DOCTYPE') || src.includes('<!ENTITY')) return bad();
  let pos = 0;
  const space = (): void => {
    while (pos < src.length && /[ \r\n\t]/.test(src.charAt(pos))) pos++;
  };
  const take = (tag: string): boolean => {
    space();
    if (!src.startsWith(tag, pos)) return false;
    pos += tag.length;
    return true;
  };
  const need = (tag: string): void => {
    if (!take(tag)) bad();
  };
  const scalar = (tag: string): string => {
    need('<' + tag + '>');
    const cdata = take('<![CDATA[');
    const end = src.indexOf(cdata ? ']]>' : '<', pos);
    if (end < pos || end - pos > 16384) bad();
    const str = src.slice(pos, end);
    pos = end + (cdata ? 3 : 0);
    need('</' + tag + '>');
    return (cdata ? str : plain(str)).trim();
  };
  const declaration = /^<\?xml version="1\.0" encoding="utf-8"\s*\?>/i.exec(src);
  if (declaration) pos = declaration[0].length;
  need('<rss version="2.0">');
  need('<channel>');
  scalar('title');
  if (scalar('link') !== 'https://www.federalreserve.gov/feeds/feeds.htm') bad();
  scalar('description');
  if (scalar('language') !== 'en') bad();
  const items: ProviderJson[] = [];
  const urls = new Set<string>();
  while (take('<item>')) {
    if (items.length >= 200) bad();
    const title = scalar('title');
    const link = scalar('link');
    const guid = scalar('guid');
    scalar('description');
    const category = scalar('category');
    const publishedAt = gmt(scalar('pubDate'));
    need('</item>');
    if (guid !== link || category !== selected.label || urls.has(link)) bad();
    urls.add(link);
    items.push(PolicyItemSchema.parse({ title, link, category, publishedAt }));
  }
  need('</channel>');
  need('</rss>');
  space();
  if (pos !== src.length) return bad();
  return items;
}
