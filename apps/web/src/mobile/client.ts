import type { z } from 'zod';
import { decodeWireJson } from '../../../../packages/contracts/src/wire-json.ts';
export async function phonePost<T>(
  route:
    | '/phone/alerts/invite'
    | '/phone/alerts/receipt'
    | '/phone/state'
    | '/phone/request'
    | '/phone/disconnect'
    | '/phone/ask'
    | '/phone/result'
    | '/phone/costs',
  body: object,
  schema: z.ZodType<T>,
  signal?: AbortSignal,
): Promise<T> {
  const deadline = AbortSignal.timeout(12000);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const response = await fetch(route, {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', 'X-Trading-Mobile': '1' },
    body: JSON.stringify(body),
    signal: stop,
  });
  if (!response.ok || !response.headers.get('content-type')?.startsWith('application/json'))
    throw new Error('MOBILE_UNAVAILABLE');
  const bytes = new Uint8Array(await response.arrayBuffer());
  stop.throwIfAborted();
  if (bytes.length > 2_000_000) throw new Error('MOBILE_OVERSIZE');
  return schema.parse(decodeWireJson(bytes));
}
