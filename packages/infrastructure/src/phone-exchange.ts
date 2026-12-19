import { createHash } from 'node:crypto';
import { codeInput, referenceDigits, deskDigits } from '../../contracts/src/phone-code.ts';
import type { PhoneAlertExchange } from '../../application/src/phone-alerts.ts';

export function alertCode(packet: string): string {
  return referenceDigits(packet, createHash('sha256').update(codeInput(packet)).digest());
}
export interface PendingTransfer {
  invite: string;
  expiry: number;
  cancel: AbortController;
  connection?: string;
  receipt?: string;
  mistakes?: number;
  release(): void;
}

// No map of devices, messages or plaintext subscriptions. A transfer lives in the original lease.
export function createAlertExchange<T extends PendingTransfer>(
  now: () => number,
  pending: () => T[],
  verify: (p: T, reply: string) => void,
  stop: () => never,
): PhoneAlertExchange {
  let guesses = 0;
  let reset = 0;
  function candidates(): T[] {
    return pending().filter((p) => !p.cancel.signal.aborted && p.expiry > now());
  }
  function validPeer(value: string): boolean {
    return /^[a-f0-9]{64}$/.test(value);
  }
  return {
    claim(code, peer) {
      if (now() >= reset) {
        reset = now() + 60_000;
        guesses = 0;
      }
      if (guesses >= 12 || !validPeer(peer) || !deskDigits.test(code)) stop();
      guesses++;
      const all = candidates();
      const found = all.filter((p) => alertCode(p.invite) === code);
      const p = found[0];
      if (
        !p ||
        found.length !== 1 ||
        p.connection ||
        p.receipt ||
        all.some((s) => s.connection === peer)
      )
        stop();
      p.connection = peer;
      return { invite: p.invite, expiresAt: new Date(p.expiry).toISOString() };
    },
    deposit(reply, peer) {
      if (!validPeer(peer)) stop();
      const p = candidates().find((s) => s.connection === peer);
      if (!p || p.receipt) stop();
      try {
        verify(p, reply);
      } catch {
        mistake(p);
        stop();
      }
      const code = alertCode(reply);
      p.receipt = reply;
      return { code, expiresAt: new Date(p.expiry).toISOString() };
    },
  };
}
export function mistake(p: PendingTransfer): void {
  p.mistakes = (p.mistakes ?? 0) + 1;
  if (p.mistakes >= 3) p.release();
}
