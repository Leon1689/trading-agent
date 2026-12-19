import { boxReceipt, receiptOrigin } from '../../../../packages/contracts/src/receipt-box.ts';
import { publicPhoneURL } from '../shared/phone-link.ts';

// Only the official public PWA may initiate this one outbound handoff. No endpoint is read from a QR.
export function publicCompanion(): boolean {
  const expected = new URL(publicPhoneURL);
  return (
    window.location.origin === expected.origin &&
    [expected.pathname, expected.pathname + 'index.html'].includes(window.location.pathname)
  );
}
const destination = receiptOrigin + '/v1/drop';
async function acknowledged(res: Response): Promise<boolean> {
  if (res.status !== 201 || res.redirected || res.url !== destination || !res.body) {
    void res.body?.cancel().catch(() => undefined);
    return false;
  }
  const reader = res.body.getReader();
  let n = 0;
  const expected = new Uint8Array([114, 49]); // Fixed two-byte acknowledgement "r1".
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) return n === expected.length;
      if (next.value.byteLength > expected.length - n) return false;
      for (const byte of next.value) if (byte !== expected[n++]) return false;
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
export async function sendReceipt(
  invite: string,
  digits: string,
  packet: string,
  expires: number,
  signal: AbortSignal,
): Promise<void> {
  if (!publicCompanion()) throw Error('RECEIPT_ORIGIN');
  const body = await boxReceipt(invite, digits, packet, expires);
  signal.throwIfAborted();
  const ctl = new AbortController();
  const stop = (): void => ctl.abort();
  const timer = window.setTimeout(stop, Math.min(8000, expires - Date.now()));
  signal.addEventListener('abort', stop, { once: true });
  try {
    const res = await fetch(destination, {
      method: 'POST',
      mode: 'cors',
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body,
      signal: ctl.signal,
    });
    if (!(await acknowledged(res)) || ctl.signal.aborted || expires <= Date.now())
      throw Error('RECEIPT_UNAVAILABLE');
  } finally {
    window.clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}
