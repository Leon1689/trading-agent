import type { AccountListEnvelope } from '../../domain/src/accounts.ts';
import {
  accountReadAllowed,
  reportAccountId,
  assertSnapshotIdentity,
  snapshotQuality,
} from '../../domain/src/accounts.ts';
import type {
  BrokerSnapshotEnvelope,
  AccountPage,
  AccountReadContext,
  AccountReadPorts,
  AccountSnapshot,
  HoldingsReportRecord,
} from '../../domain/src/accounts.ts';

/** Explicit snapshot evidence and report read use cases; no broker mutation or ledger writer. */
export class AccountReadService {
  private readonly ports: AccountReadPorts;
  constructor(ports: AccountReadPorts) {
    this.ports = ports;
  }
  private guard(context: AccountReadContext, scopes: readonly string[] = ['broker']): void {
    context.signal?.throwIfAborted();
    context.assertCurrent?.();
    if (!accountReadAllowed(context, scopes))
      throw this.ports.fail('SCOPE_DENIED', '本轮没有读取这些私人资料的授权。', 403);
  }
  private requireAccount(accountId: string): void {
    if (!this.ports.allowedAccountIds().includes(accountId))
      throw this.ports.fail('ACCOUNT_SCOPE', '账户不在券商只读白名单中。', 403);
  }
  async list(context: AccountReadContext): Promise<AccountList> {
    this.guard(context);
    const response = await this.ports.broker.accounts(context.signal);
    this.guard(context);
    const allowed = new Set(this.ports.allowedAccountIds());
    const data = response.data.filter((account) => allowed.has(account.accountId));
    if (
      (response.checks && data.length !== response.data.length) ||
      new Set(data.map((account) => account.accountId)).size !== data.length
    )
      throw this.ports.fail('ACCOUNT_IDENTITY', '券商账户列表出现重复标识。', 502);
    return { ...response, data };
  }
  async read(
    input: { accountId: string },
    context: AccountReadContext,
  ): Promise<BrokerSnapshotEnvelope> {
    this.guard(context);
    this.requireAccount(input.accountId);
    const response = await this.ports.broker.snapshot(input.accountId, context.signal, {
      traceId: context.traceId,
      taskId: context.taskId,
    });
    this.guard(context);
    this.requireAccount(input.accountId);
    assertSnapshotIdentity(input.accountId, response.data, this.ports.fail);
    return response;
  }
  async capture(
    input: { accountId: string },
    context: AccountReadContext,
  ): Promise<AccountSnapshot> {
    const response = await this.read(input, context);
    this.guard(context);
    return this.ports.snapshots.create({
      ...response,
      accountId: input.accountId,
      immutable: true,
      inputAuthority: response.mode === 'synthetic' ? 'SYNTHETIC_FIXTURE' : 'BROKER_REPORTED',
      strategyLedgerUpdated: false,
      quality: snapshotQuality(response.mode),
    });
  }
  getSnapshot(
    input: { id: string; accountId?: string },
    context: AccountReadContext,
  ): AccountSnapshot {
    this.guard(context);
    const record = this.ports.snapshots.require(input.id);
    if (input.accountId && record.accountId !== input.accountId)
      throw this.ports.fail('ACCOUNT_MISMATCH', '快照不属于指定账户。', 403);
    this.requireAccount(record.accountId);
    this.guard(context);
    return record;
  }
  async snapshot(
    input: { accountId: string; snapshotId?: string },
    context: AccountReadContext,
  ): Promise<AccountSnapshot> {
    return input.snapshotId
      ? this.getSnapshot({ id: input.snapshotId, accountId: input.accountId }, context)
      : this.capture(input, context);
  }
  listSnapshots(
    page: AccountPage,
    context: AccountReadContext,
  ): Array<Omit<AccountSnapshot, 'data'>> {
    this.guard(context);
    const allowed = new Set(this.ports.allowedAccountIds());
    return this.ports.snapshots
      .list(page)
      .filter((record) => allowed.has(record.accountId))
      .map(({ data: _data, ...record }) => record);
  }
  listReports(page: AccountPage, context: AccountReadContext): HoldingsReportRecord[] {
    this.guard(context, ['broker', 'portfolio', 'market']);
    return this.ports.reports.list(page).filter((record) => {
      const accountId = reportAccountId(record);
      return (
        accountId !== null &&
        this.ports.allowedAccountIds().includes(accountId) &&
        accountReadAllowed(context, record.requiredScopes)
      );
    });
  }
  getReport(id: string, context: AccountReadContext): HoldingsReportRecord {
    this.guard(context, ['broker', 'portfolio', 'market']);
    const record = this.ports.reports.require(id);
    this.guard(context, record.requiredScopes);
    const accountId = reportAccountId(record);
    if (!accountId)
      throw this.ports.fail(
        'REPORT_ACCOUNT_UNKNOWN',
        '旧简报账户归属无法核对；原记录保留，未放行读取。',
        403,
      );
    this.requireAccount(accountId);
    return record;
  }
}

export type AccountList = AccountListEnvelope;
