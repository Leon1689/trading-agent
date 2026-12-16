import {
  BindLedgerAccountSchema,
  UnbindLedgerAccountSchema,
  LedgerBindingReportSchema,
  LedgerBindingResultSchema,
} from '../../contracts/src/ledger-bindings.ts';
import type {
  LedgerBindingReport,
  LedgerBindingResult,
} from '../../contracts/src/ledger-bindings.ts';
import type {
  LedgerAccountBinding,
  LedgerBindingContext,
  LedgerBindingDependencies,
  LegacyLedgerBindingRow,
} from '../../domain/src/ledger-bindings.ts';

/** Human-owned assignment of the historical symbol ledger; it never modifies trade events or broker data. */
export function createLedgerBindings(dependencies: LedgerBindingDependencies): LedgerBindings {
  function check(
    condition: unknown,
    code: string,
    message: string,
    status = 400,
  ): asserts condition {
    if (!condition) throw dependencies.createError(code, message, status);
  }
  function checkpoint(context: LedgerBindingContext, mutation = false): void {
    context.signal?.throwIfAborted();
    context.assertCurrent?.();
    check(
      context.allowedScopes.includes('ledger') && context.allowedScopes.includes('broker'),
      'SCOPE_DENIED',
      '账户映射需独立授权账本与券商范围。',
      403,
    );
    if (mutation)
      check(
        context.authority === 'HUMAN_UI',
        'HUMAN_REQUIRED',
        '账本归属只能由本人在界面核对；模型不能更改。',
        403,
      );
  }
  function view(
    row: LegacyLedgerBindingRow,
    ledgerRevision: number,
    binding: LedgerAccountBinding | null,
  ): LedgerBindingView {
    const active = binding?.status === 'BOUND' ? binding : null;
    return {
      ...row,
      bindingRevision: binding?.revision ?? 0,
      binding: active
        ? {
            accountId: active.accountId,
            currency: active.currency,
            ledgerRevision: active.ledgerRevision,
            bindingRevision: active.revision,
            authority: active.authority,
          }
        : null,
      status: active
        ? active.ledgerRevision === ledgerRevision
          ? ('BOUND' as const)
          : ('STALE' as const)
        : ('UNBOUND' as const),
    };
  }
  function current(
    symbol: string,
    ledgerRevision: number,
    expectedBindingRevision: number,
  ): { row: LegacyLedgerBindingRow; binding: LedgerAccountBinding | null } {
    const snapshot = dependencies.ledger.read();
    check(
      snapshot.revision === ledgerRevision,
      'LEDGER_STALE',
      '账本版本已变化，请刷新后重新核对账户归属。',
      409,
    );
    const matching = snapshot.rows.filter((row) => row.symbol === symbol);
    check(
      matching.length === 1 && matching[0],
      'POSITION_NOT_FOUND',
      '没有唯一的该标的账本记录。',
      404,
    );
    const row = matching[0];
    const binding = dependencies.bindings.get(symbol);
    check(
      (binding?.revision ?? 0) === expectedBindingRevision,
      'VERSION_CONFLICT',
      '账户映射已被更新，请刷新后重新核对。',
      409,
    );
    return { row, binding };
  }
  return {
    list(context: LedgerBindingContext) {
      checkpoint(context);
      const snapshot = dependencies.ledger.read();
      return LedgerBindingReportSchema.parse({
        ledgerRevision: snapshot.revision,
        allowedAccountIds: [...new Set(dependencies.allowedAccountIds())],
        rows: snapshot.rows.map((row) =>
          view(row, snapshot.revision, dependencies.bindings.get(row.symbol)),
        ),
      });
    },
    bind(input: unknown, context: LedgerBindingContext) {
      checkpoint(context, true);
      const args = BindLedgerAccountSchema.parse(input);
      check(
        dependencies.allowedAccountIds().includes(args.accountId),
        'ACCOUNT_SCOPE',
        '账户不在当前部署明确配置的白名单中。',
        403,
      );
      return dependencies.bindings.transaction(() => {
        const { row, binding } = current(
          args.symbol,
          args.ledgerRevision,
          args.expectedBindingRevision,
        );
        check(
          row.positionKnown && row.shares !== null && row.nominalCost !== null,
          'POSITION_NOT_KNOWN',
          '缺少股数或名义成本的账本不能确认归属。',
          409,
        );
        check(
          binding?.status !== 'BOUND' ||
            (binding.accountId === args.accountId && binding.currency === args.currency),
          'ACCOUNT_MAPPING_CONFLICT',
          '已有另一账户或币种归属；需先由本人显式解绑，不能直接覆盖。',
          409,
        );
        checkpoint(context, true);
        check(
          dependencies.receiptOwnerMatches?.(args.symbol, args.accountId, args.currency) !== false,
          'ACCOUNT_MAPPING_CONFLICT',
          '该标的有已确认的来源账户或美元现金流，不能绑定到其他账户或币种。',
          409,
        );
        const saved = dependencies.bindings.save(
          {
            symbol: args.symbol,
            authority: 'HUMAN_UI',
            status: 'BOUND',
            ledgerRevision: args.ledgerRevision,
            accountId: args.accountId,
            currency: args.currency,
          },
          args.expectedBindingRevision,
        );
        check(
          dependencies.ledger.read().revision === args.ledgerRevision,
          'LEDGER_STALE',
          '核对过程中账本已变化，映射未保存。',
          409,
        );
        dependencies.bindings.audit({
          operation: 'ledger.binding',
          actor: 'human',
          symbol: args.symbol,
          accountId: args.accountId,
          currency: args.currency,
          ledgerRevision: args.ledgerRevision,
          bindingRevision: saved.revision,
        });
        return LedgerBindingResultSchema.parse({
          ...view(row, args.ledgerRevision, saved),
          ledgerRevision: args.ledgerRevision,
        });
      });
    },
    unbind(input: unknown, context: LedgerBindingContext) {
      checkpoint(context, true);
      const args = UnbindLedgerAccountSchema.parse(input);
      return dependencies.bindings.transaction(() => {
        const { row, binding } = current(
          args.symbol,
          args.ledgerRevision,
          args.expectedBindingRevision,
        );
        check(
          binding?.status === 'BOUND',
          'BINDING_NOT_FOUND',
          '当前没有需要解除的账户归属。',
          409,
        );
        checkpoint(context, true);
        const saved = dependencies.bindings.save(
          {
            symbol: args.symbol,
            authority: 'HUMAN_UI',
            status: 'UNBOUND',
            ledgerRevision: args.ledgerRevision,
            accountId: null,
            currency: null,
          },
          args.expectedBindingRevision,
        );
        check(
          dependencies.ledger.read().revision === args.ledgerRevision,
          'LEDGER_STALE',
          '操作过程中账本已变化，解绑未保存。',
          409,
        );
        dependencies.bindings.audit({
          operation: 'ledger.unbind',
          actor: 'human',
          symbol: args.symbol,
          accountId: null,
          currency: null,
          ledgerRevision: args.ledgerRevision,
          bindingRevision: saved.revision,
        });
        return LedgerBindingResultSchema.parse({
          ...view(row, args.ledgerRevision, saved),
          ledgerRevision: args.ledgerRevision,
        });
      });
    },
  };
}

export interface LedgerBindingView extends LegacyLedgerBindingRow {
  bindingRevision: number;
  binding: {
    accountId: string | null;
    currency: string | null;
    ledgerRevision: number;
    bindingRevision: number;
    authority: 'HUMAN_UI';
  } | null;
  status: 'BOUND' | 'UNBOUND' | 'STALE';
}
export interface LedgerBindings {
  list(context: LedgerBindingContext): LedgerBindingReport;
  bind(input: unknown, context: LedgerBindingContext): LedgerBindingResult;
  unbind(input: unknown, context: LedgerBindingContext): LedgerBindingResult;
}
