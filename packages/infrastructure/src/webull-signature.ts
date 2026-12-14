import { createHash, createHmac } from 'node:crypto';
/** Pure signature bytes, no I/O. The read adapter is the only caller that supplies credentials. */
export function webullSignature(input: {
  path: string;
  query: Readonly<Record<string, string>>;
  appKey: string;
  appSecret: string;
  host: string;
  timestamp: string;
  nonce: string;
  body?: string;
}): string {
  const headers = {
    'x-app-key': input.appKey,
    'x-timestamp': input.timestamp,
    'x-signature-algorithm': 'HMAC-SHA256',
    'x-signature-version': '1.0',
    'x-signature-nonce': input.nonce,
    host: input.host,
  };
  const params: Record<string, string> = { ...input.query, ...headers };
  const sorted = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  const content =
    `${input.path}&${sorted}` +
    (input.body ? '&' + createHash('sha256').update(input.body).digest('hex').toUpperCase() : '');
  // RFC3986 escaping; encodeURIComponent alone leaves five punctuation characters unescaped.
  const encoded = encodeURIComponent(content).replace(
    /[!'()*]/g,
    (character) => '%' + character.charCodeAt(0).toString(16).toUpperCase(),
  );
  return createHmac('sha256', input.appSecret + '&')
    .update(encoded)
    .digest('base64');
}
