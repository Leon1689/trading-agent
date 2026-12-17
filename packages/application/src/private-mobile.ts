import type { AccountSelection } from '../../contracts/src/account-selection.ts';
import {
  LinkPhoneSchema,
  PhoneAdminSchema,
  PhoneCostsSchema,
  PhoneStateSchema,
  PhoneQuestionSchema,
  PhoneCostRequestSchema,
  type LinkPhone,
  type PhoneAdmin,
  type PhonePermissions,
  type PhoneState,
  type PhoneQuestion,
  type PhoneTurn,
  type PhoneCosts,
  type PhoneCostRequest,
} from '../../contracts/src/private-mobile.ts';
import {
  StockCostReportSchema,
  type StockCostRequest,
} from '../../contracts/src/stock-cost-report.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { PhoneResearch, type PhoneResearchPorts, type PhoneContext } from './phone-research.ts';
interface MobilePorts extends PhoneResearchPorts {
  costs(query: StockCostRequest, context: PhoneContext): unknown | Promise<unknown>;
  now(): number;
  createId(): string;
  newCode(): string;
  origin: string;
  model: boolean;
  ledger: boolean;
}
export interface PhoneOwner {
  selection: AccountSelection;
  revoked: AbortSignal;
  expiresAt: number;
  sessionId: string;
}
interface Grant {
  device: string;
  sessionId: string;
  linkId: string;
  expiresAt: number;
  selection: AccountSelection;
  permissions: PhonePermissions;
  controller: AbortController;
  research: PhoneResearch;
  release(): void;
}
interface Pending {
  device: string;
  code: string;
  expiresAt: number;
  mistakes: number;
}
const stamp = (ms: number): string => new Date(ms).toISOString();
function refuse(code = 'MOBILE_DENIED', status = 403): never {
  throw new TradingError(code, '请在本机核对手机连接和已允许的范围。', status);
}
/** One active phone. No generic request, order, broker, account switch or file ports. */
export class PrivateMobileService {
  private readonly ports: MobilePorts;
  private rev = 0;
  private pending: Pending | null = null;
  private grant: Grant | null = null;
  private nextInvite = 0;
  private ended = false;
  constructor(ports: MobilePorts) {
    this.ports = ports;
  }
  private expire(): void {
    if (this.ended) refuse();
    if (this.pending && this.pending.expiresAt <= this.ports.now()) this.clear();
    if (
      this.grant &&
      (this.grant.expiresAt <= this.ports.now() || this.grant.controller.signal.aborted)
    )
      this.clear();
  }
  private clear(): void {
    const old = this.grant;
    this.grant = null;
    this.pending = null;
    this.rev++;
    old?.release();
  }
  close(): void {
    this.ended = true;
    this.clear();
  }
  private access(device: string): Grant {
    this.expire();
    if (!this.grant || this.grant.device !== device) refuse();
    return this.grant;
  }
  admin(_owner: string): PhoneAdmin {
    this.expire();
    const g = this.grant;
    return PhoneAdminSchema.parse({
      enabled: true,
      revision: this.rev,
      pending: !!this.pending,
      linked: !!g,
      model: this.ports.model,
      ledger: this.ports.ledger,
      expiresAt: g ? stamp(g.expiresAt) : null,
      origin: this.ports.origin,
      permissions: g?.permissions ?? null,
      remaining: g?.permissions.research ? g.research.remaining : 0,
    });
  }
  request(device: string): PhoneState {
    this.expire();
    if (this.grant || this.pending || this.ports.now() < this.nextInvite)
      refuse('MOBILE_BUSY', 409);
    this.pending = {
      device,
      code: this.ports.newCode(),
      expiresAt: this.ports.now() + 180000,
      mistakes: 0,
    };
    this.nextInvite = this.ports.now() + 3000;
    this.rev++;
    return this.status(device);
  }
  status(device: string | undefined): PhoneState {
    this.expire();
    const p = this.pending;
    if (device && p?.device === device)
      return PhoneStateSchema.parse({
        state: 'PENDING',
        code: p.code,
        expiresAt: stamp(p.expiresAt),
      });
    const g = this.grant;
    if (!device || !g || g.device !== device) return { state: 'UNPAIRED' };
    return PhoneStateSchema.parse({
      state: 'LINKED',
      linkId: g.linkId,
      scope: g.selection.accountId ? 'ACCOUNT' : 'LOCAL_ONLY',
      expiresAt: stamp(g.expiresAt),
      permissions: g.permissions,
      remaining: g.permissions.research ? g.research.remaining : 0,
      current: g.research.current,
      canTrade: false,
      canApprove: false,
    });
  }
  approve(input: LinkPhone, owner: PhoneOwner): PhoneAdmin {
    const approved = LinkPhoneSchema.parse(input);
    this.expire();
    const p = this.pending;
    if (
      !p ||
      this.grant ||
      owner.revoked.aborted ||
      owner.expiresAt <= this.ports.now() ||
      owner.selection.accountId !== approved.selection.accountId ||
      owner.selection.revision !== approved.selection.revision
    )
      refuse('MOBILE_REVIEW_EXPIRED', 409);
    if (
      (approved.permissions.research && !this.ports.model) ||
      (approved.permissions.costs && !this.ports.ledger)
    )
      refuse();
    if (p.code !== approved.code) {
      p.mistakes++;
      if (p.mistakes >= 3) this.clear();
      refuse('MOBILE_CODE', 409);
    }
    const expiresAt = Math.min(owner.expiresAt, this.ports.now() + approved.hours * 3600000);
    const controller = new AbortController();
    const expire = (): void => {
      if (this.grant?.controller === controller) this.clear();
    };
    const timer = setTimeout(expire, Math.max(1, expiresAt - this.ports.now()));
    timer.unref?.();
    owner.revoked.addEventListener('abort', expire, { once: true });
    this.rev++;
    this.grant = {
      device: p.device,
      sessionId: this.ports.createId(),
      linkId: this.ports.createId(),
      selection: { ...owner.selection },
      permissions: approved.permissions,
      expiresAt,
      controller,
      research: new PhoneResearch(this.ports, approved.questions),
      release: () => {
        clearTimeout(timer);
        owner.revoked.removeEventListener('abort', expire);
        controller.abort();
      },
    };
    this.pending = null;
    return this.admin(owner.sessionId);
  }
  revoke(revision: number, owner: string): PhoneAdmin {
    this.expire();
    if (revision !== this.rev) refuse('MOBILE_REVIEW_EXPIRED', 409);
    this.clear();
    return this.admin(owner);
  }
  leave(device: string): void {
    this.expire();
    if (this.pending?.device === device || this.grant?.device === device) this.clear();
  }
  private context(grant: Grant): PhoneContext {
    return {
      actor: 'human',
      humanSessionId: grant.sessionId,
      traceId: this.ports.createId(),
      selectedAccountId: grant.selection.accountId ?? undefined,
      signal: grant.controller.signal,
      selectionSignal: grant.controller.signal,
    };
  }
  async ask(device: string, question: PhoneQuestion): Promise<PhoneTurn> {
    const g = this.access(device);
    if (!g.permissions.research) refuse();
    const view = await g.research.ask(
      PhoneQuestionSchema.parse(question),
      g.selection,
      this.context(g),
    );
    if (this.access(device) !== g) refuse();
    return view;
  }
  async read(device: string, requestId: string): Promise<PhoneTurn> {
    const g = this.access(device);
    if (!g.permissions.research) refuse();
    const view = await g.research.read(requestId, this.context(g));
    if (this.access(device) !== g) refuse();
    return view;
  }
  async costs(device: string, input: PhoneCostRequest): Promise<PhoneCosts> {
    const g = this.access(device);
    if (!g.permissions.costs) refuse();
    const { selection } = g;
    const query = PhoneCostRequestSchema.parse(input);
    const report = StockCostReportSchema.parse(
      await this.ports.costs(
        {
          ...query,
          selection,
          allowedScopes: selection.accountId ? ['ledger', 'broker'] : ['ledger'],
        },
        this.context(g),
      ),
    );
    if (
      this.access(device) !== g ||
      report.selection.accountId !== selection.accountId ||
      report.selection.revision !== selection.revision ||
      (selection.accountId ? report.scope !== 'ACCOUNT' : report.scope === 'ACCOUNT') ||
      report.rows.some(
        (r) =>
          (query.symbol && r.symbol !== query.symbol) ||
          (r.cost && r.cost.basis !== 'PERSONAL_LEDGER'),
      ) ||
      new Set(report.rows.map((r) => r.symbol)).size !== report.rows.length
    )
      refuse('MOBILE_SCOPE_CHANGED', 409);
    return PhoneCostsSchema.parse({
      revision: report.revision,
      scope: report.scope,
      rows: report.rows.slice(0, 250),
      truncated: report.rows.length > 250,
      checkedAt: stamp(this.ports.now()),
    });
  }
}
