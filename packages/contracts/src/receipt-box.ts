import { invitationPattern, phoneDigits, receiptPattern } from './phone-code.ts';

// One fixed destination. Invitations, device details and codes must never appear in the request.
export const receiptOrigin = 'https://trading-agent-receipts.linennuo1689.chatgpt.site';
export const boxPattern = /^[A-Za-z0-9_-]{5584}$/;
const text = new TextEncoder();
const context = 'trading-agent/receipt-box/v1/';
const bytes = 4160;
function check(value: boolean): asserts value {
  if (!value) throw Error('RECEIPT_INVALID');
}
async function digest(value: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', text.encode(value));
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
}
function encode(value: Uint8Array): string {
  return btoa(String.fromCharCode(...value))
    .replaceAll('+', '-')
    .replaceAll('/', '_');
}
async function envelope(invite: string, code: string): Promise<{ key: CryptoKey; slot: string }> {
  // Independent key and lookup derivations. Even knowing the short number isn't enough.
  const token = await takeReceiptToken(invite, code);
  const slot = await digest(token);
  const base = await crypto.subtle.importKey('raw', text.encode(invite), 'HKDF', false, [
    'deriveKey',
  ]);
  const key = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: text.encode(code), info: text.encode(context + 'seal') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  return { key, slot };
}
export function takeReceiptToken(invite: string, code: string): Promise<string> {
  check(invitationPattern.test(invite) && phoneDigits.test(code));
  return digest(context + 'take/' + invite + '/' + code);
}
// The input is already encrypted to the ephemeral desktop public key.
// This separate wrapper hides even its challenge, reference digits and variable length.
export async function boxReceipt(
  invite: string,
  code: string,
  receipt: string,
  expires: number,
): Promise<string> {
  check(Number.isSafeInteger(expires) && expires > Date.now() && expires <= Date.now() + 300000);
  check(receiptPattern.test(receipt) && receipt.split('.')[1] === invite.split('.')[1]);
  const { key, slot } = await envelope(invite, code);
  const plain = new Uint8Array(bytes);
  plain.set(text.encode(receipt));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: text.encode(context + slot) },
    key,
    plain,
  );
  const packed = new Uint8Array(iv.length + encrypted.byteLength);
  packed.set(iv);
  packed.set(new Uint8Array(encrypted), iv.length);
  check(expires > Date.now());
  return 'r1.' + slot + '.' + expires + '.' + encode(packed);
}
export async function openReceiptBox(invite: string, code: string, box: string): Promise<string> {
  check(boxPattern.test(box));
  const raw = Uint8Array.from(atob(box.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0),
  );
  const { key, slot } = await envelope(invite, code);
  const data = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: raw.subarray(0, 12), additionalData: text.encode(context + slot) },
    key,
    raw.subarray(12),
  );
  const receipt = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
    .decode(data)
    .replace(/\0+$/, '');
  check(receiptPattern.test(receipt) && receipt.split('.')[1] === invite.split('.')[1]);
  return receipt;
}
