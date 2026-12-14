import { TradingError } from './trading-error.ts';
export type AmendmentStage =
  | 'SUBMITTING'
  | 'AWAITING_REPLY'
  | 'ACKNOWLEDGED'
  | 'UNKNOWN'
  | 'OBSERVED'
  | 'CLOSED'
  | 'ABORTED'
  | 'DECLINED'
  | 'REJECTED';
export type AmendmentAction = 'MODIFY' | 'ACCEPT' | 'DECLINE';
export interface AmendmentState {
  id: string;
  revision: number;
  stage: AmendmentStage;
  action: AmendmentAction;
  originalLimit: string;
  targetLimit: string;
  requestedAt: string;
  updatedAt: string;
  observedLimit: string | null;
  warnings: string[];
  brokerStatus: string | null;
}
export type AmendmentEvent =
  | {
      kind: 'START';
      action: AmendmentAction;
      id: string;
      originalLimit: string;
      targetLimit: string;
    }
  | { kind: 'WARNING'; messages: string[] }
  | {
      kind: 'RESULT';
      stage: 'ABORTED' | 'ACKNOWLEDGED' | 'DECLINED' | 'UNKNOWN' | 'REJECTED';
      brokerStatus?: string;
    }
  | { kind: 'OBSERVE'; limitPrice: string; brokerStatus: string; terminal: boolean };
export function checkAmendment(
  value: unknown,
  code = 'AMENDMENT_CHANGED',
  status = 409,
): asserts value {
  if (!value) throw new TradingError(code, '请重新核对模拟改单、来源与账户状态。', status);
}
export function openAmendment(state: AmendmentState | undefined): boolean {
  return (
    !!state && ['SUBMITTING', 'AWAITING_REPLY', 'ACKNOWLEDGED', 'UNKNOWN'].includes(state.stage)
  );
}
export function transitionAmendment(
  old: AmendmentState | undefined,
  event: AmendmentEvent,
  at: string,
): AmendmentState {
  checkAmendment(!old || Date.parse(old.updatedAt) <= Date.parse(at), 'AMENDMENT_CLOCK');
  const updated = {
    revision: (old?.revision ?? 0) + 1,
    updatedAt: at,
    warnings: [],
    observedLimit: null,
    brokerStatus: null,
  };
  if (event.kind === 'START') {
    checkAmendment(
      event.action === 'MODIFY'
        ? !openAmendment(old)
        : old?.stage === 'AWAITING_REPLY' &&
            old.id === event.id &&
            old.targetLimit === event.targetLimit &&
            old.originalLimit === event.originalLimit,
      'AMENDMENT_PENDING',
    );
    return {
      ...updated,
      id: event.id,
      requestedAt: event.action === 'MODIFY' ? at : old!.requestedAt,
      stage: 'SUBMITTING',
      action: event.action,
      originalLimit: event.originalLimit,
      targetLimit: event.targetLimit,
    };
  }
  checkAmendment(old && openAmendment(old), 'AMENDMENT_PENDING');
  switch (event.kind) {
    case 'WARNING':
      checkAmendment(old.stage === 'SUBMITTING' && event.messages.length);
      return { ...old, ...updated, stage: 'AWAITING_REPLY', warnings: event.messages };
    case 'RESULT':
      checkAmendment(
        old.stage === 'SUBMITTING' && (event.stage !== 'DECLINED' || old.action === 'DECLINE'),
      );
      return { ...old, ...updated, stage: event.stage, brokerStatus: event.brokerStatus ?? null };
    case 'OBSERVE': {
      const applied = Number(event.limitPrice) === Number(old.targetLimit);
      checkAmendment(applied || event.terminal, 'AMENDMENT_UNPROVEN');
      return {
        ...old,
        ...updated,
        stage: applied ? 'OBSERVED' : 'CLOSED',
        observedLimit: event.limitPrice,
        brokerStatus: event.brokerStatus,
      };
    }
  }
}
export function priceNotional(price: string, quantity: number): string {
  checkAmendment(
    /^\d{1,8}(?:\.\d{1,4})?$/.test(price) &&
      Number(price) > 0 &&
      Number.isSafeInteger(quantity) &&
      quantity > 0,
    'AMENDMENT_TERMS',
  );
  const [whole = '0', rest = ''] = price.split('.');
  const value = BigInt(whole) * 10000n + BigInt(rest.padEnd(4, '0'));
  return String((value * BigInt(quantity) + 99n) / 100n);
}
