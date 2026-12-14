import {
  selectedExecutionVariant,
  applyExecutionSelections,
} from '../../domain/src/execution-resolution.ts';
import { pins, evidenceHash } from './reconciliation-pins.ts';
import { observeStatements } from './statement-observations.ts';
import { compareBrokerOrders } from '../../domain/src/reconciliation-orders.ts';
import { compareLedgerEvents, cashCoverage } from '../../domain/src/reconciliation-evidence.ts';
import type { ReconciliationReportBody } from '../../domain/src/reconciliation.ts';
import { observeExecutions } from './execution-observations.ts';
import { reconcileCash } from '../../domain/src/cash-reconciliation.ts';
import { comparePositions, compareExecutions } from '../../domain/src/reconciliation.ts';
import type {
  CreateReconciliationInput,
  ReconciliationOrder,
  ReconciliationPorts,
  ReconciliationReport,
} from '../../domain/src/reconciliation.ts';

/** Reads independent account/ledger/order snapshots; only reports, opt-in observations and scoped conflict notices can be written. */
export class ReconciliationService {
  private readonly ports: ReconciliationPorts;
  constructor(ports: ReconciliationPorts) {
    this.ports = ports;
  }
  private orders(accountId: string): ReconciliationOrder[] {
    const orders = this.ports.orders.listAccount(accountId);
    if (orders.length > 10_000)
      throw this.ports.fail('RECONCILIATION_LIMIT', '账户订单超过本地对账上限，请分批归档后核对。');
    return orders;
  }
  private versions(orders: ReconciliationOrder[]): string {
    return this.ports.fingerprint(orders.map((order) => [order.id, order.revision]));
  }
  get(id: string): ReconciliationReport & { stale: boolean } {
    const report = this.ports.reports.require(id);
    const observationHistoryChanged = [
      ...(report.executionObservations?.items ?? []),
      ...(report.fixed?.observations ?? []),
    ].some((item) => {
      const store = 'eventId' in item.identity ? this.ports.statements : this.ports.observations;
      return (
        store.get(item.key)?.revision !== item.revision ||
        (this.ports.resolutions.current(item.key)?.revision ?? 0) !==
          (item.resolution?.revision ?? 0)
      );
    });
    let stale =
      observationHistoryChanged ||
      !report.fixed ||
      evidenceHash(this.ports, id, report) !== report.evidenceHash;
    if (!stale && report.fixed) {
      try {
        const snapshot = this.ports.snapshots.require(report.snapshotId);
        const ledger = this.ports.ledger.read();
        const orders = this.orders(report.accountId);
        const now = pins(this.ports, snapshot, ledger, orders, report.bindings);
        stale =
          !snapshot.immutable ||
          snapshot.accountId !== report.accountId ||
          snapshot.revision !== report.snapshotRevision ||
          ledger.revision !== report.ledgerRevision ||
          this.versions(orders) !== report.orderVersions ||
          now.ledgerHash !== report.fixed.ledgerHash ||
          now.ordersHash !== report.fixed.ordersHash ||
          now.snapshotHash !== report.fixed.snapshotHash ||
          now.bindingsHash !== report.fixed.bindingsHash;
      } catch {
        // Historical evidence remains readable when its source is absent or no longer valid.
        stale = true;
      }
    }
    return {
      ...report,
      stale,
      observationHistoryChanged,
      ledgerUpdated: false,
      orderSubmissionEnabled: false,
    };
  }
  list(): Record<string, unknown>[] {
    return this.ports.reports.list(this.ports.listLimit).map((report) => {
      const {
        fixed: _fixed,
        evidenceHash: _evidenceHash,
        positions: _positions,
        executions: _executions,
        orderFills: _fills,
        bindings: _bindings,
        cash: _cash,
        executionObservations: _observations,
        ...summary
      } = this.get(report.id);
      return summary;
    });
  }
  create(input: CreateReconciliationInput): ReconciliationReport & { stale: boolean } {
    return this.ports.transaction(() => this.createFixedReport(input));
  }
  private createFixedReport(
    input: CreateReconciliationInput,
  ): ReconciliationReport & { stale: boolean } {
    const { fail } = this.ports;
    const snapshot = this.ports.snapshots.require(input.snapshotId);
    if (input.accountId !== undefined && input.accountId !== snapshot.accountId)
      throw fail('ACCOUNT_MISMATCH', '固定快照不属于所选账户。', 409);
    const ledger = this.ports.ledger.read();
    if (ledger.revision !== input.ledgerRevision)
      throw fail('VERSION_CONFLICT', '账本已改变，请重新核对映射。', 409);
    if (!input.accountScopeConfirmed)
      throw fail('ACCOUNT_SCOPE_REQUIRED', '账本未绑定账户；请确认所选股票属于快照账户。');
    if (!snapshot.immutable || snapshot.data.accountId !== snapshot.accountId)
      throw fail('SNAPSHOT_INVALID', '快照账户或固定版本无效。');
    const positions = comparePositions(ledger, snapshot, input.bindings, fail);
    const orders = this.orders(snapshot.accountId);
    const frozen = pins(this.ports, snapshot, ledger, orders, input.bindings);
    const reportId = this.ports.newId();
    const statements = observeStatements(this.ports, input, snapshot, reportId);
    const observations = input.executionNamespace
      ? observeExecutions(this.ports.observations, snapshot, input.executionNamespace, reportId)
      : null;
    if (observations) {
      for (const item of observations.report.items) {
        const resolution = this.ports.resolutions.current(item.key);
        if (resolution) item.resolution = resolution;
      }
    }
    const conflictingIds = new Set(
      observations?.report.items
        .filter((item) => item.status === 'CONFLICT' && !selectedExecutionVariant(item))
        .map((item) => item.identity.executionId),
    );
    const selected = applyExecutionSelections(
      snapshot.data.executions,
      observations?.report.items ?? [],
    );
    const { executions, orderFills } = compareExecutions(
      { ...snapshot, data: { ...snapshot.data, executions: selected.rows } },
      orders,
      conflictingIds,
    );
    for (const row of executions) {
      const decision = selected.decisions.find((item) => item.executionId === row.executionId);
      if (decision)
        Object.assign(row, {
          evidenceBasis: 'HUMAN_DECLARED_SELECTION',
          resolutionRevision: decision.revision,
          selectedFingerprint: decision.fingerprint,
        });
    }
    const limitations = [
      ...(!snapshot.data.coverage?.accountAtomic ? ['NON_ATOMIC_BROKER_SNAPSHOT'] : []),
      ...(!snapshot.data.coverage?.executionsComplete
        ? ['EXECUTION_WINDOW_NOT_COMPLETE_HISTORY']
        : []),
      'NO_AUTOMATIC_LEDGER_POSTING',
      'CASH_TAX_COST_OPTIONS_AND_CORPORATE_ACTIONS_NOT_RECONCILED',
    ];
    if (selected.decisions.length) limitations.push('HUMAN_SELECTED_EXECUTION_EVIDENCE');
    if (snapshot.mode === 'synthetic') limitations.push('SYNTHETIC_INPUT_NOT_ACCOUNT_EVIDENCE');
    const received = snapshot.receivedAt ? Date.parse(snapshot.receivedAt) : NaN;
    const now = this.ports.now();
    if (!Number.isFinite(received) || received > now || now - received > 300_000)
      limitations.push('STALE_OR_UNKNOWN_SNAPSHOT_TIME');
    if (!snapshot.asOf) limitations.push('NO_ATOMIC_AS_OF_TIME');
    if (snapshot.data.executions === null) limitations.push('EXECUTIONS_UNAVAILABLE');
    const cash = statements.evidence.map((evidence) =>
      reconcileCash(snapshot.accountId, evidence, snapshot.data.cash ?? [], now, snapshot.asOf),
    );
    if (cash?.length) {
      limitations.splice(
        limitations.indexOf('CASH_TAX_COST_OPTIONS_AND_CORPORATE_ACTIONS_NOT_RECONCILED'),
        1,
        'CASH_USER_DECLARATION_NOT_BROKER_VERIFIED',
        'TAX_COST_OPTIONS_AND_CORPORATE_ACTIONS_NOT_RECONCILED',
      );
    }
    const brokerOrders = compareBrokerOrders(
      snapshot.accountId,
      snapshot.data.orders,
      orders,
      snapshot.data.coverage?.ordersComplete === true,
    );
    const coverage = cashCoverage(snapshot, cash);
    const { events, openings } = compareLedgerEvents({
      ledger,
      bindings: input.bindings,
      accountId: snapshot.accountId,
      executions,
      cash,
      coverage,
      links: input.statementLinks?.items ?? [],
      fail,
    });
    const disagreements =
      orderFills.filter((r) => r.status === 'OVERFILLED' || r.status === 'VISIBLE_EXCEEDS_RECEIPT')
        .length +
      positions.filter((r) => r.reason === 'DUPLICATE_CONTRACT').length +
      executions.filter(
        (r) => r.status === 'IDENTITY_MISMATCH' || r.status === 'AMBIGUOUS_ORDER_REF',
      ).length +
      coverage.filter(
        (r) => r.status === 'CLOSING_TIME_MISMATCH' || r.status === 'AMBIGUOUS_CURRENCY',
      ).length +
      brokerOrders.filter((row) => ['DIFFERENCE', 'CONFLICT'].includes(row.status)).length +
      events.filter((e) => e.status === 'DIFFERENCE').length +
      openings.filter((o) => o.status === 'RECORDED_OVERLAP').length +
      cash.filter((c) => c.status === 'DIFFERENCE_DECLARED').length +
      (observations ? 0 : executions.filter((e) => e.status === 'CONFLICTING_DUPLICATES').length);
    const cashConflicts = cash.reduce(
      (n, c) => n + c.events.filter((e) => e.issues.includes('CASH_EVENT_ID_CONFLICT')).length,
      0,
    );
    const conflicts = disagreements + cashConflicts + conflictingIds.size;
    if (statements.selections) limitations.push('HUMAN_SELECTED_STATEMENT_EVIDENCE');
    if (coverage.some((r) => r.status !== 'MATCH_DECLARED'))
      limitations.push('CASH_COVERAGE_INCOMPLETE');
    if (!snapshot.data.orders || !snapshot.data.coverage?.ordersComplete)
      limitations.push('ORDER_WINDOW_NOT_COMPLETE_HISTORY');
    if (events.length) limitations.push('LINKS_AND_UNITS_ARE_HUMAN_DECLARATIONS');
    const body: ReconciliationReportBody = {
      fixed: {
        ...frozen,
        brokerOrders,
        orderCoverage: !snapshot.data.orders
          ? 'UNAVAILABLE'
          : snapshot.data.coverage?.ordersComplete
            ? 'COMPLETE'
            : 'PARTIAL',
        openings,
        events,
        cashCoverage: coverage,
        observations: statements.items,
        conflicts,
      },
      schemaVersion: 1,
      accountId: snapshot.accountId,
      snapshotId: snapshot.id,
      snapshotRevision: snapshot.revision,
      ledgerRevision: input.ledgerRevision,
      bindings: input.bindings,
      orderVersions: this.versions(orders),
      source: snapshot.source ?? null,
      inputAuthority: snapshot.inputAuthority ?? 'UNKNOWN',
      asOf: snapshot.asOf ?? null,
      receivedAt: snapshot.receivedAt ?? null,
      createdAt: new Date(now).toISOString(),
      status: 'REVIEW_REQUIRED',
      positions,
      ...(observations
        ? {
            executionObservations: observations.report,
            executionConflictCount: observations.report.summary.conflicts,
          }
        : {}),
      ...(cash?.length ? { cash } : {}),
      executions,
      orderFills,
      limitations,
      missing: snapshot.missing ?? [],
      summary: {
        positionDifferences: positions.filter((row) => row.status === 'DIFFERENCE').length,
        positionUnresolved: positions.filter(
          (row) => !['MATCH', 'DIFFERENCE'].includes(String(row.status)),
        ).length,
        executionIssues: executions.filter((row) => row.status !== 'LINKED').length,
      },
      review: null,
      ledgerUpdated: false,
      orderSubmissionEnabled: false,
    };
    body.evidenceHash = evidenceHash(this.ports, reportId, body);
    const report = this.ports.reports.save(reportId, body, 0);
    const newIssues = disagreements + (input.observeCash ? statements.newConflicts : cashConflicts);
    if (newIssues) {
      const key = this.ports.fingerprint([
        frozen,
        input.bindings,
        brokerOrders,
        events,
        cash,
        executions,
      ]);
      this.ports.notifyDifferences(key, report.id, newIssues, body.createdAt);
    }
    if (observations && observations.newConflicts > 0)
      this.ports.notifyConflict(report.id, observations.newConflicts, new Date(now).toISOString());
    const latest = this.get(report.id);
    if (latest.stale)
      throw fail('REPORT_STALE', '生成过程中源版本或报告内容发生变化，请重新核对。', 409);
    return latest;
  }
  review(input: {
    id: string;
    revision: number;
    note: string;
  }): ReconciliationReport & { stale: boolean } {
    return this.ports.transaction(() => {
      const report = this.get(input.id);
      if (report.revision !== input.revision || report.stale)
        throw this.ports.fail(
          'REPORT_STALE',
          '报告版本或源账本/订单已变化，请生成新报告再复核。',
          409,
        );
      if (!input.note.trim() || input.note.length > 4000)
        throw this.ports.fail('INVALID_NOTE', '请输入1到4000字的复核意见。');
      if (report.review)
        throw this.ports.fail('ALREADY_REVIEWED', '该报告已复核；请创建新报告保留记录。', 409);
      const body: ReconciliationReportBody = {
        ...report,
        status: 'REVIEWED',
        review: {
          note: input.note.trim(),
          at: new Date(this.ports.now()).toISOString(),
          actor: 'human',
        },
      };
      body.evidenceHash = evidenceHash(this.ports, input.id, body);
      this.ports.reports.save(input.id, body, input.revision);
      const result = this.get(input.id);
      if (result.stale)
        throw this.ports.fail('REPORT_STALE', '复核期间源记录变化，请重新生成对账报告。', 409);
      return result;
    });
  }
}
