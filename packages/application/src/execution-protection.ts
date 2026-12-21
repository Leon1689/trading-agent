import {
  ProtectionRequestSchema,
  ProtectionReportSchema,
} from '../../contracts/src/execution-protection.ts';
import type {
  ProtectionState,
  ProtectionReport,
  ProtectionRequest,
  ProtectionIssue,
} from '../../contracts/src/execution-protection.ts';
import { PreviewFeeSchema } from '../../contracts/src/order-resources.ts';
import type { AccountSnapshot } from '../../domain/src/accounts.ts';
import type {
  BudgetOrder,
  BudgetAssessment,
  SavedExecutionBudget,
} from '../../domain/src/execution-budget.ts';
import { ExecutionBudgetError } from '../../domain/src/execution-budget.ts';
import { valueProtectionSnapshot, maximum } from '../../domain/src/execution-valuation.ts';
import type { Valuation } from '../../domain/src/execution-valuation.ts';
import {
  evaluateProtection,
  protectionExpiry,
  stopAt,
} from '../../domain/src/execution-protection.ts';

type StateChange = Omit<ProtectionState, 'revision' | 'updatedAt'>;
type Evidence = {
  snapshot: AccountSnapshot;
  sourceKey: string;
  readRevision: number;
  source: 'SYNTHETIC_FIXTURE' | 'IBKR_PAPER_READ';
};
export type ReviewedProtection = {
  revision: number;
  snapshotId: string;
  sourceKey: string;
  readRevision: number;
  expiresAt: string;
};
export function protectionSelection(
  hash: ProtectionPorts['hash'],
  sessionId: string,
  accountId: string,
  revision: number,
): string {
  return hash(['protection.selection', sessionId, accountId, revision]);
}
type Candidate = { order: BudgetOrder; assessment: BudgetAssessment };
export interface ProtectionPorts {
  now(): number;
  hash(value: unknown): string;
  transaction<T>(work: () => T): T;
  get(id: string): SavedExecutionBudget | null;
  orders(id: string): BudgetOrder[];
  state(id: string): ProtectionState | null;
  write(body: StateChange, revision: number): ProtectionState;
  readRevision(id: string): number;
  latest(id: string): Evidence | null;
  capture?(id: string, signal: AbortSignal): Promise<string>;
}
function fail(code: string): never {
  throw new ExecutionBudgetError(code, '账户保护记录、版本或来源已变化，请重新读取账户并核对。');
}
export function commissionMinor(row: BudgetOrder): bigint | null {
  const parsed = PreviewFeeSchema.safeParse(row.preview);
  if (!parsed.success) return null;
  const [whole = '', fraction = ''] = parsed.data.whatIf.amount.commission.split('.');
  return BigInt(whole) * 100n + (BigInt(fraction.padEnd(6, '0')) + 9999n) / 10000n;
}
type Check = { issues: ProtectionIssue[]; value: Valuation | null; state: ProtectionState };
export class ExecutionProtectionService {
  private readonly ports: ProtectionPorts;
  constructor(ports: ProtectionPorts) {
    this.ports = ports;
  }
  private current(policy: SavedExecutionBudget): ProtectionState {
    const state = this.ports.state(policy.accountId);
    if (
      !policy.protection ||
      !state ||
      state.policyRevision !== policy.revision ||
      state.phase === 'DISABLED'
    )
      fail('BUDGET_PROTECTION_STATE');
    return state;
  }
  /** Called within the same transaction as a human budget edit. */
  configure(
    previous: SavedExecutionBudget | null,
    next: SavedExecutionBudget,
    reset: boolean,
  ): void {
    const prior = previous?.protection ? this.current(previous) : this.ports.state(next.accountId);
    if (!previous?.protection && prior && prior.phase !== 'DISABLED')
      fail('BUDGET_PROTECTION_STATE');
    const retain = !!previous?.protection && !!next.protection && !reset;
    this.ports.write(
      {
        id: next.accountId,
        policyRevision: next.revision,
        phase: next.protection ? 'WAITING' : 'DISABLED',
        sample: null,
        peakMinor: retain ? prior!.peakMinor : null,
        stop: retain ? prior!.stop : null,
        latestReceivedAt: retain ? prior!.latestReceivedAt : null,
        sourceKey: retain ? (prior!.sourceKey ?? null) : null,
      },
      prior?.revision ?? 0,
    );
  }
  private policy(input: ProtectionRequest): SavedExecutionBudget {
    const policy = this.ports.get(input.accountId);
    if (!policy?.protection || policy.revision !== input.revision) fail('BUDGET_POLICY_CHANGED');
    return policy;
  }
  private sample(evidence: Evidence): NonNullable<ProtectionState['sample']> {
    const { snapshot, readRevision, source } = evidence;
    return {
      snapshotId: snapshot.id,
      readRevision,
      source,
      digest: this.ports.hash(snapshot),
      receivedAt: snapshot.receivedAt!,
    };
  }
  private check(policy: SavedExecutionBudget, orders: BudgetOrder[], candidate?: Candidate): Check {
    const state = this.current(policy);
    const reasons: ProtectionIssue[] = policy.status === 'PAUSED' ? ['PAUSED'] : [];
    if (state.stop) reasons.push(state.stop);
    const blocked = (issue: ProtectionIssue): Check => ({
      state,
      issues: [...reasons, issue],
      value: null,
    });
    if (!state.sample)
      return blocked(
        state.phase === 'READING'
          ? 'READ_PENDING'
          : state.phase === 'FAILED'
            ? 'READ_FAILED'
            : 'NO_READ',
      );
    const source = this.ports.latest(policy.accountId);
    if (
      !source ||
      source.sourceKey !== state.sourceKey ||
      source.readRevision !== state.sample.readRevision ||
      source.source !== state.sample.source ||
      source.snapshot.id !== state.sample.snapshotId ||
      source.snapshot.receivedAt !== state.sample.receivedAt ||
      this.ports.hash(source.snapshot) !== state.sample.digest
    )
      return blocked('READ_CHANGED');
    const { value, issues } = valueProtectionSnapshot(
      source.snapshot,
      policy.protection!,
      this.ports.now(),
    );
    if (!value) return { state, issues: [...reasons, ...issues], value: null };
    if (state.peakMinor === null || value.net > BigInt(state.peakMinor))
      return blocked('READ_CHANGED');
    return {
      state,
      value,
      issues: evaluateProtection({
        accountId: policy.accountId,
        limits: policy.protection!,
        value,
        peak: BigInt(state.peakMinor),
        stop: state.stop,
        orders,
        issues: [...reasons, ...issues],
        ...(candidate
          ? { candidate: { ...candidate, commissionMinor: commissionMinor(candidate.order) } }
          : {}),
      }),
    };
  }
  /** Internal, read-only check. A legacy sample without a browser selection
   * binding stays usable by its original budget, but cannot be adopted. */
  reviewed(
    accountId: string,
    selectionKey: string,
    candidateId?: string,
  ): ReviewedProtection | null {
    const policy = this.ports.get(accountId);
    if (!policy?.protection || policy.status !== 'ACTIVE') return null;
    const orders = this.ports.orders(accountId);
    // The order's own warning is validated with its exact candidate in apply().
    const { state, value, issues } = this.check(
      policy,
      candidateId ? orders.filter((o) => o.id !== candidateId) : orders,
    );
    if (
      !value ||
      issues.length ||
      state.stop ||
      !state.sourceKey ||
      state.sample?.selectionKey !== selectionKey
    )
      return null;
    return {
      revision: state.revision,
      snapshotId: state.sample.snapshotId,
      sourceKey: state.sourceKey,
      readRevision: state.sample.readRevision,
      expiresAt: new Date(value.expires).toISOString(),
    };
  }
  /** No network calls inside the order reservation. The transaction rechecks
   * source authority, latest snapshot, policy, receipts and age on every attempt. */
  apply(
    policy: SavedExecutionBudget,
    rows: BudgetOrder[],
    order: BudgetOrder,
    assessment: BudgetAssessment,
  ): BudgetAssessment {
    const { state, issues, value } = this.check(policy, rows, { order, assessment });
    if (!value || !state.sample || issues.length)
      return {
        ...assessment,
        decision: 'BLOCK',
        reasons: [...assessment.reasons, ...issues.map((i) => 'PROTECTION_' + i)],
      };
    return {
      ...assessment,
      protection: {
        fingerprint: this.ports.hash([
          policy,
          state,
          order.fields,
          order.preview,
          assessment.commitment,
        ]),
        receivedAt: state.sample.receivedAt,
        source: state.sample.source,
        revision: state.revision,
        expiresAt: new Date(protectionExpiry(value, order)).toISOString(),
      },
    };
  }
  private report(
    policy: SavedExecutionBudget,
    selectionRevision: number,
    check: Check,
  ): ProtectionReport {
    const { issues, state, value } = check;
    return ProtectionReportSchema.parse({
      accountId: policy.accountId,
      policyRevision: policy.revision,
      selectionRevision,
      revision: state.revision,
      source: value ? (state.sample?.source ?? null) : null,
      status: issues.length ? 'BLOCKED' : 'CHECKED',
      issues: [...new Set(issues)],
      receivedAt: value ? (state.sample?.receivedAt ?? null) : null,
      oldestAt: value ? new Date(value.oldest).toISOString() : null,
      expiresAt: value ? new Date(value.expires).toISOString() : null,
      netMinor: value?.net.toString() ?? null,
      peakMinor: value ? state.peakMinor : null,
      grossMinor: value?.gross.toString() ?? null,
      cashMinor: value?.cash.toString() ?? null,
      settledMinor: value?.settled.toString() ?? null,
      availableMinor: value?.available.toString() ?? null,
      freeMinor: value?.free.toString() ?? null,
      positionCount: value?.count ?? null,
      stop: state.stop,
      executionAuthorized: false,
      orderSubmitted: false,
    });
  }
  async review(
    raw: unknown,
    context: { actor: string; signal: AbortSignal; humanSessionId?: string },
  ): Promise<ProtectionReport> {
    const parsed = ProtectionRequestSchema.safeParse(raw);
    if (context.actor !== 'HUMAN_UI' || !parsed.success) fail('BUDGET_PROTECTION_SCOPE');
    const input = parsed.data;
    const id = input.accountId;
    const p = this.ports;
    context.signal.throwIfAborted();
    if (!input.refresh)
      return p.transaction(() => {
        const policy = this.policy(input);
        p.readRevision(id);
        return this.report(policy, input.selectionRevision, this.check(policy, p.orders(id)));
      });
    if (!p.capture) fail('BUDGET_PROTECTION_SCOPE');
    // Invalidate the old read before awaiting any I/O. A crash leaves a
    // non-executable READING state. Only a fresh human request can replace it.
    const ticket = p.transaction(() => {
      const previous = this.current(this.policy(input));
      const state = p.write({ ...previous, phase: 'READING', sample: null }, previous.revision);
      return state.revision;
    });
    try {
      const gate = p.readRevision(id);
      let snapshotId: string;
      try {
        snapshotId = await p.capture(id, context.signal);
      } catch (error) {
        context.signal.throwIfAborted();
        if (error instanceof ExecutionBudgetError) throw error;
        throw new ExecutionBudgetError('PROTECTION_READ_FAILED', '上次读取失败，旧数据已失效。');
      }
      context.signal.throwIfAborted();
      return p.transaction(() => {
        const policy = this.policy(input);
        const state = this.current(policy);
        if (state.revision !== ticket || state.phase !== 'READING') fail('BUDGET_EVIDENCE_CHANGED');
        const evidence = p.latest(id);
        if (!evidence || evidence.readRevision !== gate || evidence.snapshot.id !== snapshotId)
          fail('BUDGET_EVIDENCE_CHANGED');
        if (state.peakMinor !== null && state.sourceKey !== evidence.sourceKey)
          fail('BUDGET_PROTECTION_SOURCE_CHANGED');
        const result = valueProtectionSnapshot(evidence.snapshot, policy.protection!, p.now());
        const { value } = result;
        if (
          !value ||
          (state.latestReceivedAt && value.received < Date.parse(state.latestReceivedAt))
        ) {
          const failed = p.write({ ...state, phase: 'FAILED', sample: null }, ticket);
          return this.report(policy, input.selectionRevision, {
            state: failed,
            value: null,
            issues: [
              ...(state.stop ? [state.stop] : []),
              ...(!value ? result.issues : ['TIME' as const]),
            ],
          });
        }
        const peak = maximum(value.net, BigInt(state.peakMinor ?? value.net.toString()));
        const sample = this.sample(evidence);
        if (context.humanSessionId)
          sample.selectionKey = protectionSelection(
            p.hash,
            context.humanSessionId,
            id,
            input.selectionRevision,
          );
        const stop = state.stop ?? stopAt(value.net, peak, policy.protection!);
        p.write(
          {
            ...state,
            phase: 'CHECKED',
            sample,
            peakMinor: peak.toString(),
            stop,
            latestReceivedAt: sample.receivedAt,
            sourceKey: evidence.sourceKey,
          },
          ticket,
        );
        return this.report(policy, input.selectionRevision, this.check(policy, p.orders(id)));
      });
    } catch (error) {
      p.transaction(() => {
        const current = p.state(id);
        if (current?.revision === ticket && current.phase === 'READING')
          p.write({ ...current, phase: 'FAILED', sample: null }, ticket);
      });
      throw error;
    }
  }
}
