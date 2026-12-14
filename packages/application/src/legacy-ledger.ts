import {
  LegacyLedgerProposalSchema,
  LegacyLedgerProposalResultSchema,
} from '../../contracts/src/legacy-ledger.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
export interface LegacyLedgerPort {
  view(): unknown;
  change(
    input: {
      action: 'propose';
      revision: number;
      data: { requestId: string; action: string; data: Record<string, unknown> };
    },
    signal?: AbortSignal,
  ): unknown;
}
/** Proposal-only port cannot commit or approve ledger changes. */
export class LegacyLedgerService {
  private readonly ledger: LegacyLedgerPort | null;
  constructor(ledger: LegacyLedgerPort | null) {
    this.ledger = ledger;
  }
  read(): unknown {
    return this.requireLedger().view();
  }
  propose(value: unknown, signal?: AbortSignal): unknown {
    const input = LegacyLedgerProposalSchema.safeParse(value);
    if (!input.success) throw new TradingError('INVALID_INPUT', '账本提议参数无效。');
    const { revision, requestId, action, data } = input.data;
    const result = LegacyLedgerProposalResultSchema.safeParse(
      this.requireLedger().change(
        { action: 'propose', revision, data: { requestId, action, data } },
        signal,
      ),
    );
    if (!result.success)
      throw new TradingError('INVALID_LEDGER_RESULT', '账本提议返回数据无效。', 500);
    return {
      revision: result.data.revision,
      status: 'PENDING_USER_REVIEW',
      proposals: result.data.proposals.filter((proposal) => proposal.status === 'pending'),
      ledgerCommitted: false,
    };
  }
  private requireLedger(): LegacyLedgerPort {
    if (!this.ledger) throw new TradingError('LEDGER_UNAVAILABLE', '原账本插件未加载。', 503);
    return this.ledger;
  }
}
