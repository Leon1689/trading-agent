import { codeInput, referenceDigits } from '../../../../packages/contracts/src/phone-code.ts';

export function encode(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}
export function decode(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[\w-]{1,1024}$/.test(value)) throw new Error('FORMAT');
  const decoded = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0),
  );
  if (encode(decoded) !== value) throw new Error('FORMAT');
  return decoded;
}
export function parseInvite(value: string): {
  challenge: Uint8Array<ArrayBuffer>;
  vapid: Uint8Array<ArrayBuffer>;
  receiver: Uint8Array<ArrayBuffer>;
} {
  const match = /^ta1\.([\w-]{22})\.([\w-]{87})\.([\w-]{87})$/.exec(value);
  if (!match) throw new Error('FORMAT');
  const challenge = decode(match[1]!);
  const vapid = decode(match[2]!);
  const receiver = decode(match[3]!);
  if (vapid[0] !== 4 || receiver[0] !== 4 || match[2] === match[3]) throw new Error('KEY');
  return { challenge, vapid, receiver };
}
export async function shortCode(packet: string): Promise<string> {
  const input = codeInput(packet);
  // Verify both public points before presenting a scanned invitation for approval.
  if (packet.startsWith('ta1.')) {
    const { vapid, receiver } = parseInvite(packet);
    await Promise.all(
      [vapid, receiver].map((point) =>
        crypto.subtle.importKey('raw', point, { name: 'ECDH', namedCurve: 'P-256' }, false, []),
      ),
    );
  }
  const hash = await crypto.subtle.digest('SHA-256', input);
  return referenceDigits(packet, new Uint8Array(hash));
}

export const formatCode = (value: string): string => value.match(/.{1,4}/g)?.join(' ') ?? '';
