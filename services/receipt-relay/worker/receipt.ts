// A fixed-size envelope and a digest. Neither the invitation nor the digits are inputs.
const PHONE = 'https://leon1689.github.io';
const DROP = /^r1\.([0-9a-f]{64})\.(\d{13})\.([A-Za-z0-9_-]{5584})$/;
const TAKE = /^r1\.([0-9a-f]{64})$/;
const bursts = new Map<string, number>();
let windowEnd = 0;
function allowed(req: Request): boolean {
  const time = Date.now();
  if (time >= windowEnd) {
    bursts.clear();
    windowEnd = time + 60000;
  }
  // Coarse, in-memory load shedding only. No network identifiers go into D1.
  const host = req.headers.get('CF-Connecting-IP') ?? 'shared';
  if (bursts.size >= 512 && !bursts.has(host)) return false;
  const n = (bursts.get(host) ?? 0) + 1;
  bursts.set(host, n);
  return n <= 60;
}
async function text(req: Request): Promise<string> {
  if (!req.body || Number(req.headers.get('content-length')) > 5700) return '';
  const reader = req.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  try {
    let s = '';
    for (;;) {
      const r = await reader.read();
      if (r.done) return s;
      if (r.value.byteLength > 5700 - s.length) return '';
      s += decoder.decode(r.value);
      if (!/^[a-zA-Z0-9_.-]*$/.test(s)) return '';
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
async function digest(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2,'0')).join('');
}
const headers = {
  'Cache-Control': 'private, no-store, max-age=0',
  'Content-Type': 'text/plain; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Vary': 'Origin',
};
export async function handle(request: Request, db?: D1Database): Promise<Response> {
  const url = new URL(request.url);
  const phone = url.pathname === '/v1/drop';
  const origin = request.headers.get('origin');
  const respond = (status: number, value = '') => new Response(value || null, {
    status,
    headers: phone && origin === PHONE ? {...headers, 'Access-Control-Allow-Origin':PHONE} : headers,
  });
  if (url.search || url.username || url.password) return respond(400);
  if (request.method === 'GET' && url.pathname === '/') return respond(200, 'trading agent · 加密回执');
  if (!phone && url.pathname !== '/v1/take') return respond(404);
  if (request.method !== 'POST') return respond(405);
  if (phone ? origin !== PHONE : origin !== null) return respond(403);
  if (!/^text\/plain(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type') ?? '') ||
      request.headers.has('content-encoding') || request.headers.has('authorization')) return respond(415);
  if (!db) return respond(503);
  if (!allowed(request)) return respond(429);
  try {
    const body = await text(request);
    const now = Date.now();
    const clean = db.prepare('DELETE FROM receipts WHERE expires <= ?1').bind(now);
    if (phone) {
      const m = DROP.exec(body);
      if (!m) return respond(400);
      const until = Number(m[2]);
      if (until <= now || until > now + 300000) return respond(400);
      const [ , inserted ] = await db.batch([
        clean,
        db.prepare('INSERT OR IGNORE INTO receipts(slot,box,expires) SELECT ?1,?2,?3 WHERE (SELECT COUNT(*) FROM receipts) < 256')
          .bind(m[1],m[3],until),
      ]);
      return inserted.meta.changes === 1 && Date.now() < until ? respond(201,'r1') : respond(409);
    }
    const m = TAKE.exec(body);
    if (!m) return respond(400);
    const slot = await digest(m[1]);
    // D1 executes the select and erase in a single transaction. Keep a tombstone to reject replay.
    const [ , selected, cleared ] = await db.batch([
      clean,
      db.prepare('SELECT box,expires FROM receipts WHERE slot=?1 AND expires>?2 AND box IS NOT NULL').bind(slot,now),
      db.prepare('UPDATE receipts SET box=NULL WHERE slot=?1 AND box IS NOT NULL').bind(slot),
    ]);
    const row = selected.results[0] as {box:string,expires:number} | undefined;
    if (!row || Date.now() >= row.expires || cleared.meta.changes !== 1) return respond(404);
    return respond(200, row.box);
  } catch {
    return respond(503);
  }
}
