import type { StockCostRequest } from '../../../packages/contracts/src/stock-cost-report.ts';
import type {
  StockBasisInput,
  StockBasisSaveSchema,
} from '../../../packages/contracts/src/stock-basis.ts';
import type { MonitorSessionRequest } from '../../../packages/contracts/src/strategy-session.ts';
import type { PushNotice, PushSend } from '../../../packages/contracts/src/notification-push.ts';
import type {
  StrategyLocalInput,
  StrategyLocalSave,
} from '../../../packages/contracts/src/strategy-local-history.ts';
import type {
  PersonalRecordQuery,
  PersonalRecordPrepare,
  PersonalRecordConfirm,
} from '../../../packages/contracts/src/personal-records.ts';
import type {
  LongOptionReadRequestSchema,
  LongOptionPreviewRequestSchema,
  LongOptionSaveRequestSchema,
} from '../../../packages/contracts/src/long-options.ts';
import type {
  LedgerOptionOpenReadRequestSchema,
  LedgerOptionOpenPreviewRequestSchema,
  LedgerOptionOpenSaveRequestSchema,
} from '../../../packages/contracts/src/ledger-option-open.ts';
import type {
  LedgerOptionCloseReadRequestSchema,
  LedgerOptionClosePreviewRequestSchema,
  LedgerOptionCloseSaveRequestSchema,
} from '../../../packages/contracts/src/ledger-option-close.ts';
import type {
  LedgerCorrectionReversalQuerySchema,
  LedgerCorrectionReversalInputSchema,
  LedgerCorrectionReversalSaveSchema,
} from '../../../packages/contracts/src/ledger-correction-reversal.ts';
import type {
  WheelRollCreate,
  WheelRollReview,
} from '../../../packages/contracts/src/wheel-roll.ts';
import type { StrategyRecordImportSchema } from '../../../packages/contracts/src/strategy-records.ts';
import type { ReplacementPlanRequestSchema } from '../../../packages/contracts/src/orders.ts';
import type {
  HttpRequestDiagnostics,
  HttpResponseDiagnostics,
} from '../../../packages/contracts/src/http-diagnostics.ts';
import type {
  LedgerDeliveryReadRequestSchema,
  LedgerDeliveryPreviewRequestSchema,
  LedgerDeliverySaveRequestSchema,
} from '../../../packages/contracts/src/ledger-delivery.ts';
import type {
  BrokerReadAccessSchema,
  BrokerReadChangeSchema,
} from '../../../packages/contracts/src/broker-read-connection.ts';
import type {
  PersonalDataPrepareSchema,
  PersonalDataConfirmSchema,
} from '../../../packages/contracts/src/personal-data.ts';
import type {
  LedgerCorrectionContextInputSchema,
  LedgerCorrectionInputSchema,
  LedgerCorrectionSaveSchema,
} from '../../../packages/contracts/src/ledger-correction.ts';
import type {
  OpeningCoverageInput,
  OpeningCoverageSaveSchema,
} from '../../../packages/contracts/src/ledger-opening-editor.ts';
import type {
  ResearchShareRequestSchema,
  ResearchFollowPreviewSchema,
  ResearchFollowReadSchema,
  ResearchFollowDraftSchema,
} from '../../../packages/contracts/src/research-follow.ts';
import type {
  ReconciliationHumanCreateSchema,
  ReconciliationHumanReviewSchema,
  ReconciliationQuerySchema,
} from '../../../packages/contracts/src/reconciliation.ts';
import type { createStrategyAllocation } from '../../../packages/application/src/strategy-allocation.ts';
import type {
  ArenaListSchema,
  ArenaHistorySchema,
  ArenaDetailSchema,
  ArenaFollowSchema,
} from '../../../packages/contracts/src/strategy-arena.ts';
import type {
  NotificationPolicy,
  NotificationQuery,
  RetentionApply,
} from '../../../packages/contracts/src/notification-retention.ts';
import type { PersonalCapabilities } from '../../../packages/contracts/src/personal-capabilities.ts';
import type {
  ResearchMemoryAccessSchema,
  ResearchMemorySaveSchema,
  ResearchMemoryRemoveSchema,
} from '../../../packages/contracts/src/research-memory.ts';
import type {
  MonitorScopesSchema,
  MonitorStartRequestSchema,
  MonitorSnapshotRequestSchema,
  MonitorMutationRequestSchema,
  MonitorReplaceRequestSchema,
  StrategyArchiveRequestSchema,
} from '../../../packages/contracts/src/strategy-monitor-api.ts';
import type { z } from 'zod';
import type {
  AccountQuerySchema,
  ChatListQuerySchema,
  CreateChatSchema,
  CreateOrderDraftSchema,
  HumanReviewSchema,
  OrderListQuerySchema,
  PositionBriefQuerySchema,
  SendChatSchema,
  SettingsSchema,
  UpdateChatSchema,
  UpdateOrderDraftSchema,
  JobConfigureSchema,
  JobUpdateSchema,
  OrderWatchSchema,
  ProfileUpdateSchema,
  LedgerBindingSchema,
  LedgerUnbindSchema,
  WorkspaceChatQuerySchema,
} from '../../../packages/contracts/src/api.ts';
import type {
  chatJobStartSchema,
  chatJobHistoryInputSchema,
  chatJobReadSchema,
  chatJobActionSchema,
  chatJobRecoverSchema,
} from '../../../packages/contracts/src/chat-jobs.ts';
import type { workspaceForkSchema } from '../../../packages/contracts/src/workspace-features.ts';
import type { ChatFeedbackInput } from '../../../packages/contracts/src/chat-feedback.ts';
import type { SearchInput } from '../../../packages/contracts/src/workspace-search.ts';
import type {
  SharePreviewInput,
  ShareCreateInput,
} from '../../../packages/contracts/src/share-preview.ts';
import type { fileImportSchema } from '../../../packages/contracts/src/files.ts';
import type { savePortfolioSchema } from '../../../packages/contracts/src/portfolio.ts';
import type { alertInputSchema } from '../../../packages/contracts/src/alerts.ts';
import type { TradingTaskName } from '../../../packages/contracts/src/trading-tasks.ts';

export interface ResearchFollowApiPort {
  share(input: z.infer<typeof ResearchShareRequestSchema>, context: HumanRequestContext): ApiResult;
  preview(
    input: z.infer<typeof ResearchFollowPreviewSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  read(input: z.infer<typeof ResearchFollowReadSchema>, context: HumanRequestContext): ApiResult;
  draft(input: z.infer<typeof ResearchFollowDraftSchema>, context: HumanRequestContext): ApiResult;
}
export interface HumanRequestContext {
  readonly selectedAccountId?: string;
  readonly selectionSignal?: AbortSignal;
  readonly actor: 'human';
  readonly humanSessionId: string;
  readonly traceId: string;
  readonly signal: AbortSignal;
}
export type ApiResult = unknown | Promise<unknown>;
export interface WheelRollApiPort {
  cash(
    id: string,
    input: import('../../../packages/contracts/src/wheel-roll-cash.ts').WheelRollCashInput,
    context: HumanRequestContext,
  ): ApiResult;
  list(accountId: string, context: HumanRequestContext): ApiResult;
  create(input: WheelRollCreate, context: HumanRequestContext): ApiResult;
  recheck(id: string, input: WheelRollReview, context: HumanRequestContext): ApiResult;
}
export interface ChatApiPort {
  list(input: z.infer<typeof ChatListQuerySchema>, context: HumanRequestContext): ApiResult;
  create(input: z.infer<typeof CreateChatSchema>, context: HumanRequestContext): ApiResult;
  get(id: string, context: HumanRequestContext): ApiResult;
  update(
    id: string,
    input: z.infer<typeof UpdateChatSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  send(id: string, input: z.infer<typeof SendChatSchema>, context: HumanRequestContext): ApiResult;
  recover(id: string, revision: number, context: HumanRequestContext): ApiResult;
}
export interface ChatJobsApiPort {
  start(
    chatId: string,
    input: z.infer<typeof chatJobStartSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  current(
    chatId: string,
    context: HumanRequestContext & { allowedScopes?: readonly string[] },
  ): ApiResult;
  history(
    input: z.infer<typeof chatJobHistoryInputSchema>,
    context: HumanRequestContext & { allowedScopes?: readonly string[] },
  ): ApiResult;
  read(
    input: z.infer<typeof chatJobReadSchema>,
    context: HumanRequestContext & { allowedScopes: readonly string[] },
  ): ApiResult;
  cancel(input: z.infer<typeof chatJobActionSchema>, context: HumanRequestContext): ApiResult;
  recover(
    input: z.infer<typeof chatJobRecoverSchema>,
    context: HumanRequestContext & { allowedScopes: readonly string[] },
  ): ApiResult;
}
export interface PositionApiPort {
  activity(
    input: import('../../../packages/contracts/src/account-activity.ts').ActivityInput,
    context: HumanRequestContext,
  ): ApiResult;
  compareStatements(
    input: import('../../../packages/contracts/src/statement-comparison.ts').StatementComparisonRequest,
    context: HumanRequestContext,
  ): ApiResult;
  importContribution(
    id: string,
    input: import('../../../packages/contracts/src/holdings-contribution.ts').HoldingsContributionRequest,
    context: HumanRequestContext,
  ): ApiResult;
  report(
    id: string,
    input: import('../../../packages/contracts/src/holdings-report.ts').HoldingsReportRead,
    context: HumanRequestContext,
  ): ApiResult;
  accounts(input: z.infer<typeof AccountQuerySchema>, context: HumanRequestContext): ApiResult;
  brief(input: z.infer<typeof PositionBriefQuerySchema>, context: HumanRequestContext): ApiResult;
}
export interface InboxApiPort {
  notifications?(input: { limit: number; offset: number }, context: HumanRequestContext): ApiResult;
  list(input: { limit: number; offset: number }, context: HumanRequestContext): ApiResult;
  read(id: string, revision: number, context: HumanRequestContext): ApiResult;
}
export interface NotificationPushApiPort {
  channel(context: HumanRequestContext): ApiResult;
  preview(input: PushNotice, context: HumanRequestContext): ApiResult;
  deliver(input: PushSend, context: HumanRequestContext): ApiResult;
}
export interface NotificationRetentionApiPort {
  policy(context: HumanRequestContext): ApiResult;
  list(input: NotificationQuery, context: HumanRequestContext): ApiResult;
  configure(input: NotificationPolicy, context: HumanRequestContext): ApiResult;
  preview(context: HumanRequestContext): ApiResult;
  apply(input: RetentionApply, context: HumanRequestContext): ApiResult;
  restore(input: { id: string; revision: number }, context: HumanRequestContext): ApiResult;
}
export interface OrderApiPort {
  previewEdit(
    id: string,
    input: z.infer<typeof UpdateOrderDraftSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  list(input: z.infer<typeof OrderListQuerySchema>, context: HumanRequestContext): ApiResult;
  get(id: string, context: HumanRequestContext): ApiResult;
  create(input: z.infer<typeof CreateOrderDraftSchema>, context: HumanRequestContext): ApiResult;
  update(
    id: string,
    input: z.infer<typeof UpdateOrderDraftSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  prepare(id: string, revision: number, context: HumanRequestContext): ApiResult;
  discard(id: string, revision: number, context: HumanRequestContext): ApiResult;
  refresh(id: string, context: HumanRequestContext): ApiResult;
}
/** Only human routes receive this port. Never inject it into chat/task/model services. */
export interface HumanOrderApiPort {
  inspectHistory?(
    id: string,
    input: import('../../../packages/contracts/src/ibkr-history.ts').PaperHistoryRequest,
    context: HumanRequestContext,
  ): ApiResult;
  planReplacement(
    id: string,
    input: z.infer<typeof ReplacementPlanRequestSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  createReplacement(id: string, revision: number, context: HumanRequestContext): ApiResult;
  resources(id: string, revision: number, context: HumanRequestContext): ApiResult;
  review(
    id: string,
    input: z.infer<typeof HumanReviewSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  release(
    id: string,
    input: { revision: number; confirmationToken: string },
    context: HumanRequestContext,
  ): ApiResult;
  confirm(
    id: string,
    input: { revision: number; confirmationToken: string },
    context: HumanRequestContext,
  ): ApiResult;
}
export interface TaskApiContext {
  readonly reviewSession?: string;
  readonly reviewSelectionRevision?: number;
  readonly selectedAccountId?: string;
  readonly traceId?: string;
  readonly allowedScopes: readonly string[];
  readonly signal: AbortSignal;
  readonly chatId?: string;
}
export type TaskApiPort = Readonly<
  Record<TradingTaskName, (input: unknown, context: TaskApiContext) => Promise<unknown>>
>;
export interface SettingsApiPort {
  get(context: HumanRequestContext): ApiResult;
  update(input: z.infer<typeof SettingsSchema>, context: HumanRequestContext): ApiResult;
}
export interface LibraryApiPort {
  conversationStrategies(chatId: string, input: unknown, context: HumanRequestContext): ApiResult;
  listFiles(context: HumanRequestContext): ApiResult;
  importFile(input: z.infer<typeof fileImportSchema>, context: HumanRequestContext): ApiResult;
  getFile(id: string, context: HumanRequestContext): ApiResult;
  inspectFile(id: string, context: HumanRequestContext): ApiResult;
  exportChat(id: string, context: HumanRequestContext): ApiResult;
  listPortfolios(context: HumanRequestContext): ApiResult;
  savePortfolio(
    input: z.infer<typeof savePortfolioSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  getPortfolio(id: string, context: HumanRequestContext): ApiResult;
  listStrategies(
    input: { state: 'ACTIVE' | 'ARCHIVED' | 'ALL'; limit: number; offset: number },
    context: HumanRequestContext,
  ): ApiResult;
  getStrategy(id: string, context: HumanRequestContext): ApiResult;
  listBacktests(context: HumanRequestContext): ApiResult;
  getBacktest(id: string, context: HumanRequestContext): ApiResult;
}
export interface MonitoringApiPort {
  status(context: HumanRequestContext): ApiResult;
  createAlert(input: z.infer<typeof alertInputSchema>, context: HumanRequestContext): ApiResult;
  updateAlert(
    id: string,
    input: { revision: number; enabled: boolean },
    context: HumanRequestContext,
  ): ApiResult;
  evaluateAlert(id: string, context: HumanRequestContext): ApiResult;
  watchOrder(
    id: string,
    input: z.infer<typeof OrderWatchSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  configureJob(input: z.infer<typeof JobConfigureSchema>, context: HumanRequestContext): ApiResult;
  updateJob(
    id: string,
    input: z.infer<typeof JobUpdateSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  runJob(id: string, context: HumanRequestContext): ApiResult;
}
export interface ProfileApiPort {
  get(context: HumanRequestContext): ApiResult;
  update(input: z.infer<typeof ProfileUpdateSchema>, context: HumanRequestContext): ApiResult;
}
/** Account ownership is a human assertion and is not a model task capability. */
export interface LedgerBindingApiPort {
  list(context: HumanRequestContext): ApiResult;
  bind(input: z.infer<typeof LedgerBindingSchema>, context: HumanRequestContext): ApiResult;
  unbind(
    symbol: string,
    input: z.infer<typeof LedgerUnbindSchema>,
    context: HumanRequestContext,
  ): ApiResult;
}
export interface WorkspaceApiPort {
  searchChats(
    input: z.infer<typeof WorkspaceChatQuerySchema>,
    context: HumanRequestContext,
  ): ApiResult;
  forkChat(input: z.infer<typeof workspaceForkSchema>, context: HumanRequestContext): ApiResult;
  trashChat(id: string, revision: number, context: HumanRequestContext): ApiResult;
  restoreChat(id: string, revision: number, context: HumanRequestContext): ApiResult;
  describeNative(id: string, context: HumanRequestContext): ApiResult;
  exportNative(id: string, context: HumanRequestContext): ApiResult;
  recordFeedback(input: ChatFeedbackInput, context: HumanRequestContext): ApiResult;
}
export interface ShareApiPort {
  preview(input: SharePreviewInput, context: HumanRequestContext): ApiResult;
  create(input: ShareCreateInput, context: HumanRequestContext): ApiResult;
  list(context: HumanRequestContext): ApiResult;
  revoke(id: string, revision: number, context: HumanRequestContext): ApiResult;
  readPublic(token: string): ApiResult;
}
export interface StrategyControlApiPort {
  reviewSession(input: MonitorSessionRequest, context: HumanRequestContext): ApiResult;
  list(input: z.infer<typeof MonitorScopesSchema>, context: HumanRequestContext): ApiResult;
  start(input: z.infer<typeof MonitorStartRequestSchema>, context: HumanRequestContext): ApiResult;
  saveSnapshot(
    input: z.infer<typeof MonitorSnapshotRequestSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  pause(
    input: z.infer<typeof MonitorMutationRequestSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  resume(
    input: z.infer<typeof MonitorMutationRequestSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  end(input: z.infer<typeof MonitorMutationRequestSchema>, context: HumanRequestContext): ApiResult;
  replaceSnapshot(
    input: z.infer<typeof MonitorReplaceRequestSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  archive(
    input: z.infer<typeof StrategyArchiveRequestSchema>,
    context: HumanRequestContext,
  ): ApiResult;
}
export interface StrategyArenaApiPort {
  previewLocal(input: StrategyLocalInput, context: HumanRequestContext): ApiResult;
  saveLocal(input: StrategyLocalSave, context: HumanRequestContext): ApiResult;
  importRecord(
    input: z.infer<typeof StrategyRecordImportSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  list(input: z.infer<typeof ArenaListSchema>, context: HumanRequestContext): ApiResult;
  history(input: z.infer<typeof ArenaHistorySchema>, context: HumanRequestContext): ApiResult;
  detail(input: z.infer<typeof ArenaDetailSchema>, context: HumanRequestContext): ApiResult;
  follow(input: z.infer<typeof ArenaFollowSchema>, context: HumanRequestContext): ApiResult;
}
export type PaperConversionApiPort = Pick<
  import('../../../packages/application/src/paper-conversion.ts').PaperConversions,
  'status' | 'review' | 'confirm' | 'release' | 'reconcile'
>;
export type PaperAmendmentApiPort = Pick<
  import('../../../packages/application/src/paper-amendment.ts').PaperAmendments,
  'status' | 'review' | 'release' | 'confirm' | 'reconcile'
>;
export type FundingTrackingApiPort = Pick<
  import('../../../packages/application/src/funding-tracking.ts').FundingTrackingService,
  'status' | 'review' | 'release' | 'confirm'
>;
export interface ExecutionBudgetApiPort {
  review(
    input: import('../../../packages/contracts/src/execution-protection.ts').ProtectionRequest,
    context: HumanRequestContext,
  ): ApiResult;
  list(context: HumanRequestContext): ApiResult;
  save(
    input: import('../../../packages/contracts/src/execution-budget.ts').ExecutionBudgetSave,
    context: HumanRequestContext,
  ): ApiResult;
}
type AllocationService = ReturnType<typeof createStrategyAllocation>;
export type StrategyAllocationApiPort = {
  funding(
    input: import('../../../packages/contracts/src/allocation-funding.ts').AllocationFundingInput,
    context: HumanRequestContext,
  ): ApiResult;
  list(input: { allowedScopes: string[] }, context: HumanRequestContext): ApiResult;
} & {
  [K in keyof AllocationService['human']]: (
    input: unknown,
    context: HumanRequestContext,
  ) => ApiResult;
};
export interface ReconciliationApiPort {
  resolutionPreview(
    input: import('../../../packages/contracts/src/execution-resolutions.ts').ExecutionResolutionPrepare,
    context: HumanRequestContext,
  ): ApiResult;
  resolutionApply(
    input: import('../../../packages/contracts/src/execution-resolutions.ts').ExecutionResolutionApply,
    context: HumanRequestContext,
  ): ApiResult;
  get(
    id: string,
    input: z.infer<typeof ReconciliationQuerySchema>,
    context: HumanRequestContext,
  ): ApiResult;
  create(
    input: z.infer<typeof ReconciliationHumanCreateSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  review(
    id: string,
    input: z.infer<typeof ReconciliationHumanReviewSchema>,
    context: HumanRequestContext,
  ): ApiResult;
}
export interface LedgerOpeningApiPort {
  preview(input: OpeningCoverageInput, context: HumanRequestContext): ApiResult;
  save(input: z.infer<typeof OpeningCoverageSaveSchema>, context: HumanRequestContext): ApiResult;
}
export interface LedgerCorrectionsApiPort {
  reversalContext(
    input: {
      input: z.infer<typeof LedgerCorrectionReversalQuerySchema>;
      allowedScopes: readonly string[];
    },
    context: HumanRequestContext,
  ): ApiResult;
  reversalPreview(
    input: {
      input: z.infer<typeof LedgerCorrectionReversalInputSchema>;
      allowedScopes: readonly string[];
    },
    context: HumanRequestContext,
  ): ApiResult;
  reversalSave(
    input: {
      input: z.infer<typeof LedgerCorrectionReversalSaveSchema>;
      allowedScopes: readonly string[];
    },
    context: HumanRequestContext,
  ): ApiResult;
  context(
    input: {
      input: z.infer<typeof LedgerCorrectionContextInputSchema>;
      allowedScopes: readonly string[];
    },
    context: HumanRequestContext,
  ): ApiResult;
  preview(
    input: { input: z.infer<typeof LedgerCorrectionInputSchema>; allowedScopes: readonly string[] },
    context: HumanRequestContext,
  ): ApiResult;
  save(
    input: { input: z.infer<typeof LedgerCorrectionSaveSchema>; allowedScopes: readonly string[] },
    context: HumanRequestContext,
  ): ApiResult;
}
export interface PersonalRecordApiPort {
  list(input: PersonalRecordQuery, context: HumanRequestContext): ApiResult;
  prepare(input: PersonalRecordPrepare, context: HumanRequestContext): ApiResult;
  export(input: PersonalRecordConfirm, context: HumanRequestContext): ApiResult;
  remove(input: PersonalRecordConfirm, context: HumanRequestContext): ApiResult;
}
export interface PersonalDataApiPort {
  prepare(
    input: z.infer<typeof PersonalDataPrepareSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  export(input: z.infer<typeof PersonalDataConfirmSchema>, context: HumanRequestContext): ApiResult;
  clear(input: z.infer<typeof PersonalDataConfirmSchema>, context: HumanRequestContext): ApiResult;
}
export interface BrokerReadApiPort {
  read(input: z.infer<typeof BrokerReadAccessSchema>, context: HumanRequestContext): ApiResult;
  connect(input: z.infer<typeof BrokerReadChangeSchema>, context: HumanRequestContext): ApiResult;
  disconnect(
    input: z.infer<typeof BrokerReadChangeSchema>,
    context: HumanRequestContext,
  ): ApiResult;
}
export interface StockCostPort {
  view(input: StockCostRequest, context: HumanRequestContext): ApiResult;
  preview(input: StockBasisInput, context: HumanRequestContext): ApiResult;
  save(input: z.infer<typeof StockBasisSaveSchema>, context: HumanRequestContext): ApiResult;
}
export interface LongOptionApiPort {
  context(
    input: z.infer<typeof LongOptionReadRequestSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  preview(
    input: z.infer<typeof LongOptionPreviewRequestSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  save(input: z.infer<typeof LongOptionSaveRequestSchema>, context: HumanRequestContext): ApiResult;
}
export interface LedgerOptionOpenApiPort {
  context(
    input: z.infer<typeof LedgerOptionOpenReadRequestSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  preview(
    input: z.infer<typeof LedgerOptionOpenPreviewRequestSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  save(
    input: z.infer<typeof LedgerOptionOpenSaveRequestSchema>,
    context: HumanRequestContext,
  ): ApiResult;
}
export interface LedgerOptionCloseApiPort {
  context(
    input: z.infer<typeof LedgerOptionCloseReadRequestSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  preview(
    input: z.infer<typeof LedgerOptionClosePreviewRequestSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  save(
    input: z.infer<typeof LedgerOptionCloseSaveRequestSchema>,
    context: HumanRequestContext,
  ): ApiResult;
}
export interface LedgerDeliveryApiPort {
  context(
    input: z.infer<typeof LedgerDeliveryReadRequestSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  preview(
    input: z.infer<typeof LedgerDeliveryPreviewRequestSchema>,
    context: HumanRequestContext,
  ): ApiResult;
  save(
    input: z.infer<typeof LedgerDeliverySaveRequestSchema>,
    context: HumanRequestContext,
  ): ApiResult;
}
import type { PhoneAlertPort } from '../../../packages/application/src/phone-alerts.ts';
export type { PhoneAlertPort };
export interface TradingApiPorts {
  readonly phoneAlerts?: PhoneAlertPort;
  readonly phone?: Pick<
    import('../../../packages/application/src/private-mobile.ts').PrivateMobileService,
    'admin' | 'approve' | 'revoke'
  >;
  readonly wheelRolls?: WheelRollApiPort;
  readonly requestAudit?: {
    run(info: HttpRequestDiagnostics, action: () => Promise<void>): Promise<void>;
    complete(info: HttpRequestDiagnostics, result: HttpResponseDiagnostics): boolean;
  };
  readonly ledgerDelivery?: LedgerDeliveryApiPort;
  readonly stockCosts?: StockCostPort;
  readonly longOption?: LongOptionApiPort;
  readonly ledgerOptionOpen?: LedgerOptionOpenApiPort;
  readonly ledgerOptionClose?: LedgerOptionCloseApiPort;
  readonly brokerReadConnection?: BrokerReadApiPort;
  readonly personalRecords?: PersonalRecordApiPort;
  readonly personalData?: PersonalDataApiPort;
  readonly ledgerCorrections?: LedgerCorrectionsApiPort;
  readonly ledgerOpening?: LedgerOpeningApiPort;
  readonly reconciliation?: ReconciliationApiPort;
  readonly strategyAllocation?: StrategyAllocationApiPort;
  readonly paperConversions?: PaperConversionApiPort;
  readonly paperAmendments?: PaperAmendmentApiPort;
  readonly fundingTracking?: FundingTrackingApiPort;
  readonly executionBudgets?: ExecutionBudgetApiPort;
  readonly strategyArena?: StrategyArenaApiPort;
  readonly personalCapabilities?: PersonalCapabilitiesApiPort;
  readonly researchMemory?: ResearchMemoryApiPort;
  readonly watchlist?: WatchlistApiPort;
  readonly localPaper?: LocalPaperApiPort;
  readonly orderStudies?: OrderStudyApiPort;
  readonly conditionalWorkspace?: ConditionalWorkspaceApiPort;
  bootstrap(context: HumanRequestContext): ApiResult;
  readonly strategyControls?: StrategyControlApiPort;
  readonly chats: ChatApiPort;
  readonly chatJobs?: ChatJobsApiPort;
  readonly positions: PositionApiPort;
  readonly inbox: InboxApiPort;
  readonly notificationRetention?: NotificationRetentionApiPort;
  readonly notificationPush?: NotificationPushApiPort;
  readonly orders: OrderApiPort;
  readonly humanOrders: HumanOrderApiPort;
  readonly tasks: TaskApiPort;
  readonly settings: SettingsApiPort;
  readonly library?: LibraryApiPort;
  readonly monitoring?: MonitoringApiPort;
  readonly profile?: ProfileApiPort;
  readonly ledgerBindings?: LedgerBindingApiPort;
  readonly workspace?: WorkspaceApiPort;
  readonly search?: { run(input: SearchInput, context: HumanRequestContext): ApiResult };
  readonly shares?: ShareApiPort;
  readonly researchFollow?: ResearchFollowApiPort;
}

export interface WatchlistApiPort {
  search(input: { limit: number; offset: number }, context: HumanRequestContext): ApiResult;
  addPrediction(
    input: { platform: 'kalshi' | 'polymarket'; marketId: string; title: string },
    context: HumanRequestContext,
  ): ApiResult;
  remove(input: { id: string; revision: number }, context: HumanRequestContext): ApiResult;
}

/** Human HTTP capabilities only. No broker gateway is available in this simulation service. */
export interface LocalPaperApiPort {
  status(context: HumanRequestContext): ApiResult;
  accounts(context: HumanRequestContext): ApiResult;
  createAccount(input: unknown, context: HumanRequestContext): ApiResult;
  orders(accountId: string, context: HumanRequestContext): ApiResult;
  preview(input: unknown, context: HumanRequestContext): ApiResult;
  confirm(
    input: { id: string; confirmationToken: string },
    context: HumanRequestContext,
  ): ApiResult;
  cancel(input: { id: string; revision: number }, context: HumanRequestContext): ApiResult;
  fill(input: unknown, context: HumanRequestContext): ApiResult;
}

export interface ResearchMemoryApiPort {
  read(input: z.infer<typeof ResearchMemoryAccessSchema>, context: HumanRequestContext): ApiResult;
  save(
    input: z.infer<typeof ResearchMemorySaveSchema> & { id?: string },
    context: HumanRequestContext,
  ): ApiResult;
  remove(
    input: z.infer<typeof ResearchMemoryRemoveSchema> & { id: string },
    context: HumanRequestContext,
  ): ApiResult;
}

export interface PersonalCapabilitiesApiPort {
  read(context: HumanRequestContext): PersonalCapabilities | Promise<PersonalCapabilities>;
}

export type OrderStudyApiPort = Record<
  'create' | 'query' | 'check' | 'cancel',
  (input: unknown, context: HumanRequestContext) => ApiResult
>;
export interface ConditionalWorkspaceApiPort {
  read(input: unknown, context: HumanRequestContext): ApiResult;
  create(input: unknown, context: HumanRequestContext): ApiResult;
  cancel(id: string, input: unknown, context: HumanRequestContext): ApiResult;
  evaluate(id: string, input: unknown, context: HumanRequestContext): ApiResult;
}
