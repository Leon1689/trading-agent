import {
  openReceiptBox,
  receiptOrigin,
  takeReceiptToken,
} from '../../contracts/src/receipt-box.ts';

const destination = receiptOrigin + '/v1/take';

// No forwarded headers, cookies, phone identifiers, digits or invitation in the request.
// The byte limit also applies to streamed replies without Content-Length.
export async function collectReceipt(
  invite: string,
  code: string,
  signal: AbortSignal,
  fetcher: typeof fetch,
): Promise<string | null> {
  const token = await takeReceiptToken(invite, code);
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(7000)]);
  bounded.throwIfAborted();
  const response = await fetcher(destination, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: 'r1.' + token,
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: bounded,
  });
  const reject = (): never => {
    throw Error('RECEIPT_UNAVAILABLE');
  };
  if (
    response.redirected ||
    (response.url && response.url !== destination) ||
    response.status !== 200 ||
    !response.body ||
    !/^text\/plain(?:;|$)/i.test(response.headers.get('content-type') ?? '') ||
    Number(response.headers.get('content-length')) > 5584
  ) {
    void response.body?.cancel().catch(() => undefined);
    if (
      response.status === 404 &&
      !response.redirected &&
      (!response.url || response.url === destination)
    )
      return null;
    return reject();
  }
  const reader = response.body.getReader();
  const bytes = new Uint8Array(5584);
  let offset = 0;
  try {
    for (;;) {
      const next = await reader.read();
      bounded.throwIfAborted();
      if (next.done) break;
      if (offset + next.value.byteLength > bytes.length) return reject();
      bytes.set(next.value, offset);
      offset += next.value.byteLength;
    }
    if (offset !== bytes.length) return reject();
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return openReceiptBox(
    invite,
    code,
    new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes),
  );
}
