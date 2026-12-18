import {
  PaperHistoryRequestSchema,
  MissingPaperOrderSchema,
  type MissingPaperOrder,
  PaperHistoryResultSchema,
  type PaperHistoryTarget,
  type PaperHistoryResult,
} from '../../contracts/src/ibkr-history.ts';
import { TradingError } from '../../domain/src/trading-error.ts';

type Owner = { actor: 'human'; selectedAccountId?: string; signal: AbortSignal };
interface HistoryPort {
  now(): number;
  order(id: string): unknown;
  permitted(id: string): boolean;
  heldUntil(): number;
  hold(at: number): boolean;
  verify(account: string, signal: AbortSignal): Promise<boolean>;
  observe(target: PaperHistoryTarget, signal: AbortSignal): Promise<PaperHistoryResult>;
}
const deny = (): never => {
  throw new TradingError(
    'PAPER_HISTORY_UNAVAILABLE',
    '原单、所选账户或独立读取权限未核实，请重新核对。',
    409,
  );
};
/** Neither approval nor a mutation of the original order is available here. */
export function createHistoryCheck(port: HistoryPort) {
  return async (id: string, raw: unknown, actor: Owner): Promise<PaperHistoryResult> => {
    const parsed = PaperHistoryRequestSchema.safeParse(raw);
    if (!parsed.success || actor.actor !== 'human') return deny();
    const { selection, revision } = parsed.data;
    const account = selection.accountId;
    const { signal } = actor;
    function inspect(): MissingPaperOrder {
      signal.throwIfAborted();
      if (actor.selectedAccountId !== account || !port.permitted(account)) return deny();
      const record = MissingPaperOrderSchema.safeParse(port.order(id)).data;
      if (
        !record ||
        record.id !== id ||
        record.revision !== revision ||
        record.fields.accountId !== account ||
        record.fields.assetClass !== 'STOCK'
      )
        return deny();
      return record;
    }
    const initial = inspect();
    function current(): void {
      const row = inspect();
      if (
        row.brokerOrderId !== initial.brokerOrderId ||
        JSON.stringify(row.fields) !== JSON.stringify(initial.fields) ||
        row.lookupGap.since !== initial.lookupGap.since
      )
        deny();
    }
    const cooldown = (until: number): PaperHistoryResult =>
      PaperHistoryResultSchema.parse({
        state: 'COOLDOWN',
        nextAt: new Date(until).toISOString(),
        checkedAt: new Date(port.now()).toISOString(),
        orderSubmitted: false,
        orderStatusVerified: false,
      });
    const held = port.heldUntil();
    if (held > port.now()) return cooldown(held);
    if (!(await port.verify(account, signal))) return deny();
    current();
    if (!port.hold(port.now())) return cooldown(port.heldUntil());
    const observation = await port.observe(
      { accountId: account, conid: initial.fields.conid, side: initial.fields.side },
      signal,
    );
    current();
    if (!(await port.verify(account, signal))) return deny();
    current();
    const result = PaperHistoryResultSchema.safeParse(observation);
    if (!result.success || result.data.state === 'COOLDOWN') return deny();
    if (result.data.state === 'NOT_VERIFIED') {
      // The local reservation owns the deadline, never a gateway-provided timestamp.
      const until = port.heldUntil();
      const nextAt = until > port.now() ? new Date(until).toISOString() : undefined;
      return PaperHistoryResultSchema.parse({ ...result.data, nextAt });
    }
    return result.data;
  };
}
