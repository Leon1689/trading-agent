import { codeInput, referenceDigits } from '../../../../packages/contracts/src/phone-code.ts';

export async function shortCode(packet: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', codeInput(packet));
  return referenceDigits(packet, new Uint8Array(hash));
}

export const formatCode = (value: string): string => value.match(/.{1,4}/g)?.join(' ') ?? '';
