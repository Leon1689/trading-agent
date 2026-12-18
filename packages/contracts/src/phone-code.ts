// Human-readable references only. Neither value is a key or a substitute for a sealed packet.
export const invitationPattern = /^ta1\.[\w-]{22}\.[\w-]{87}\.[\w-]{87}$/;
export const receiptPattern = /^ta2\.[\w-]{22}\.[\w-]{87}\.[\w-]{16}\.[\w-]{160,4000}$/;
export const deskDigits = /^[0-4]\d{11}$/;
export const phoneDigits = /^[5-9]\d{11}$/;

export function codeInput(packet: string): Uint8Array<ArrayBuffer> {
  if (!invitationPattern.test(packet) && !receiptPattern.test(packet)) throw Error('PAIR_FORMAT');
  return new TextEncoder().encode('trading-agent-alert-reference-v1/' + packet);
}
export function referenceDigits(packet: string, digest: Uint8Array): string {
  if (digest.length !== 32) throw Error('PAIR_DIGEST');
  // Disjoint decimal ranges make a code pasted back into its own device invalid.
  let n = 0;
  for (const byte of digest.subarray(0, 6)) n = n * 256 + byte;
  return String((n % 500_000_000_000) + (packet.startsWith('ta2.') ? 500_000_000_000 : 0)).padStart(
    12,
    '0',
  );
}
