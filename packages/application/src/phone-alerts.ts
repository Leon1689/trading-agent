import type { PushNotice, PushReview, PushResult } from '../../contracts/src/notification-push.ts';
import type { AppleSend, ApplePairing, ReceiptStatus } from '../../contracts/src/phone-push.ts';
import type { PushHuman } from './notification-push.ts';
export interface AppleOwner extends PushHuman {
  expiresAt: number;
  revoked: AbortSignal;
}
export interface PhoneAlertExchange {
  claim(code: string, peer: string): { invite: string; expiresAt: string };
  deposit(reply: string, peer: string): { code: string; expiresAt: string };
}
export interface PhoneAlertPort {
  readonly exchange: PhoneAlertExchange;
  state(user: PushHuman): ApplePairing;
  invite(owner: AppleOwner): ApplePairing;
  verify(input: unknown, owner: AppleOwner): Promise<ReceiptStatus>;
  enroll(input: unknown, owner: AppleOwner): ApplePairing;
  revoke(user: PushHuman): ApplePairing;
  preview(input: PushNotice, user: PushHuman): PushReview;
  deliver(input: AppleSend, user: PushHuman): Promise<PushResult>;
}
