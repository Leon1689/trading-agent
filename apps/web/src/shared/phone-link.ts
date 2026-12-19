import { deskDigits, invitationPattern } from '../../../../packages/contracts/src/phone-code.ts';
import { shortCode } from './phone-code.ts';

export const publicPhoneURL = 'https://leon1689.github.io/trading-agent/';
const entry = publicPhoneURL + '?pair=1#';
export type PairTicket = { code: string; expires: number; packet?: string };
export type PairEntry = PairTicket | 'invalid' | 'expired';

// Only a 12-digit reference goes to the private origin. The static page has no relay:
// its fragment also carries the nonce and two public keys, never a receipt or subscription.
export function invitationURL({ code, packet, expires }: PairTicket, origin?: string): string {
  if (!deskDigits.test(code) || !Number.isSafeInteger(expires)) throw Error('INVITE');
  const ref = code + '.' + expires;
  if (origin) return origin + '/#pair=' + ref;
  if (!packet || !invitationPattern.test(packet)) throw Error('INVITE');
  return entry + ref + '.' + packet;
}

export async function readInvitation(value: string, privateOrigin?: string): Promise<PairEntry> {
  if (value.length > 512) return 'invalid';
  const local = privateOrigin ? privateOrigin + '/#pair=' : '';
  const direct = !!local && value.startsWith(local);
  if (!direct && !value.startsWith(entry)) return 'invalid';
  const data = value.slice(direct ? local.length : entry.length);
  const parts = /^([0-4]\d{11})\.(\d{13})(?:\.(ta1\.[\w.-]+))?$/.exec(data);
  if (!parts || direct === !!parts[3]) return 'invalid';
  const code = parts[1]!;
  const expires = Number(parts[2]);
  const now = Date.now();
  if (expires <= now) return 'expired';
  if (expires > now + 300000) return 'invalid';
  const ticket: PairTicket = { code, expires };
  if (!direct) {
    const packet = parts[3]!;
    if (!invitationPattern.test(packet)) return 'invalid';
    try {
      if ((await shortCode(packet)) !== code) return 'invalid';
    } catch {
      return 'invalid';
    }
    if (Date.now() >= expires) return 'expired';
    ticket.packet = packet;
  }
  return invitationURL(ticket, direct ? privateOrigin : undefined) === value ? ticket : 'invalid';
}

// Consume an incoming navigation once, before awaiting crypto or registering any UI.
// The app never follows a URL from a scan. It always validates the expected destination.
export function takeInvitation(privatePage: boolean): string | null {
  const { pathname, search, hash, origin } = window.location;
  if (!hash.startsWith('#pair=') && !search.startsWith('?pair=')) return null;
  window.history.replaceState(null, '', pathname);
  if (privatePage) return search === '' && pathname === '/' ? origin + '/' + hash : '';
  return search === '?pair=1' ? publicPhoneURL + search + hash : '';
}
