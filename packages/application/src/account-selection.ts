import {
  AccountSelectionSchema,
  SelectAccountSchema,
  SelectionAccountsSchema,
} from '../../contracts/src/account-selection.ts';
import type { AccountSelection } from '../../contracts/src/account-selection.ts';

export class AccountSelectionError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 409) {
    super(message);
    this.name = 'AccountSelectionError';
    this.code = code;
    this.status = status;
  }
}
/** Browser-session selection is a revocation boundary, never an execution grant. */
export class HumanAccountSelection {
  private state: AccountSelection = { revision: 0, accountId: null };
  private controller = new AbortController();

  read(): AccountSelection {
    return { ...this.state };
  }
  binding(): { selection: AccountSelection; signal: AbortSignal } {
    return { selection: this.read(), signal: this.controller.signal };
  }
  requireCurrent(selection: AccountSelection, accountId?: string): void {
    const expected = AccountSelectionSchema.parse(selection);
    if (expected.revision !== this.state.revision || expected.accountId !== this.state.accountId)
      throw new AccountSelectionError(
        'ACCOUNT_SELECTION_CHANGED',
        '账户选择已变化，请重新核对并生成确认卡。',
      );
    if (
      accountId !== undefined &&
      this.state.accountId !== null &&
      accountId !== this.state.accountId
    )
      throw new AccountSelectionError(
        'ACCOUNT_SELECTION_MISMATCH',
        '订单不属于当前选定账户，请先切换账户并重新核对。',
        403,
      );
  }
  async select(
    input: unknown,
    ports: { accounts(signal: AbortSignal): Promise<unknown>; signal: AbortSignal },
  ): Promise<AccountSelection> {
    const parsed = SelectAccountSchema.safeParse(input);
    if (!parsed.success)
      throw new AccountSelectionError('INVALID_ACCOUNT_SELECTION', '账户选择输入无效。', 400);
    ports.signal.throwIfAborted();
    const before = this.read();
    if (parsed.data.revision !== before.revision)
      throw new AccountSelectionError(
        'ACCOUNT_SELECTION_CHANGED',
        '另一页面已切换账户，请刷新当前选择。',
      );
    if (parsed.data.accountId !== null) {
      const catalogue = SelectionAccountsSchema.safeParse(await ports.accounts(ports.signal));
      ports.signal.throwIfAborted();
      if (!catalogue.success || catalogue.data.unavailable)
        throw new AccountSelectionError(
          'ACCOUNT_SELECTION_UNAVAILABLE',
          '无法核对当前账户列表，未改变选择。',
          503,
        );
      const ids = catalogue.data.accounts.map((account) => account.accountId);
      if (new Set(ids).size !== ids.length || !ids.includes(parsed.data.accountId))
        throw new AccountSelectionError(
          'ACCOUNT_SELECTION_DENIED',
          '账户不在当前已授权列表中。',
          403,
        );
    }
    this.requireCurrent(before);
    if (before.accountId === parsed.data.accountId) return this.read();
    if (before.revision === Number.MAX_SAFE_INTEGER)
      throw new AccountSelectionError('ACCOUNT_SELECTION_EXHAUSTED', '请重新认证浏览器会话。');
    this.state = { accountId: parsed.data.accountId, revision: before.revision + 1 };
    const previous = this.controller;
    this.controller = new AbortController();
    previous.abort(
      new AccountSelectionError('ACCOUNT_SELECTION_CHANGED', '账户切换使在途审批失效。'),
    );
    return this.read();
  }
}
