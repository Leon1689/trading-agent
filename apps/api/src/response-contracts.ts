import {
  ApplePairingSchema,
  ReceiptStatusSchema,
} from '../../../packages/contracts/src/phone-push.ts';
import { PhoneAdminSchema } from '../../../packages/contracts/src/private-mobile.ts';
import { StockCostReportSchema } from '../../../packages/contracts/src/stock-cost-report.ts';
import {
  StockBasisResultSchema,
  StockBasisPreviewSchema,
} from '../../../packages/contracts/src/stock-basis.ts';
import {
  OrderStudyPageSchema,
  OrderStudyViewSchema,
} from '../../../packages/contracts/src/order-study.ts';
import {
  ConversionStatusSchema,
  ConversionChallengeSchema,
  ConversionReleasedSchema,
} from '../../../packages/contracts/src/paper-conversion.ts';
import {
  AmendmentChallengeSchema,
  AmendmentStatusSchema,
  AmendmentReleaseResultSchema,
} from '../../../packages/contracts/src/paper-amendment.ts';
import {
  TrackingStatusSchema,
  TrackingReleaseResultSchema,
  TrackingChallengeSchema,
} from '../../../packages/contracts/src/funding-tracking.ts';
import { AllocationFundingReviewSchema } from '../../../packages/contracts/src/allocation-funding.ts';
import { StrategyLocalResultSchema } from '../../../packages/contracts/src/strategy-local-history.ts';
import {
  PersonalRecordPageSchema,
  PersonalRecordPreviewSchema,
  PersonalRecordExportSchema,
  PersonalRecordRemovalSchema,
} from '../../../packages/contracts/src/personal-records.ts';
import { z } from 'zod';
import { AccountActivitySchema } from '../../../packages/contracts/src/account-activity.ts';
import { AccountSelectionSchema } from '../../../packages/contracts/src/account-selection.ts';
import {
  HumanChallengeSchema,
  HumanReleaseResultSchema,
} from '../../../packages/contracts/src/api.ts';
import { BrokerReadStatusSchema } from '../../../packages/contracts/src/broker-read-connection.ts';
import { ChatFeedbackRecordSchema } from '../../../packages/contracts/src/chat-feedback.ts';
import {
  ChatHistoryPageSchema,
  ChatJobEventsSchema,
  ChatJobMetadataSchema,
} from '../../../packages/contracts/src/chat-stream.ts';
import {
  ConditionalWorkspacePageSchema,
  ConditionalWorkspaceRecordSchema,
  ConditionalWorkspaceResultSchema,
} from '../../../packages/contracts/src/conditional-workspace.ts';
import { ConversationStrategiesSchema } from '../../../packages/contracts/src/conversation-strategies.ts';
import {
  ExecutionBudgetListSchema,
  SavedExecutionBudgetSchema,
} from '../../../packages/contracts/src/execution-budget.ts';
import { ProtectionReportSchema } from '../../../packages/contracts/src/execution-protection.ts';
import { ExecutionResolutionRecordSchema } from '../../../packages/contracts/src/execution-resolution-record.ts';
import { ExecutionResolutionPreviewSchema } from '../../../packages/contracts/src/execution-resolutions.ts';
import { StatementComparisonReportSchema } from '../../../packages/contracts/src/statement-comparison.ts';
import { HoldingsReportSchema } from '../../../packages/contracts/src/holdings-report.ts';
import {
  LedgerBindingReportSchema,
  LedgerBindingResultSchema,
} from '../../../packages/contracts/src/ledger-bindings.ts';
import {
  LedgerCorrectionReversalContextSchema,
  LedgerCorrectionReversalPreviewSchema,
  LedgerCorrectionReversalResultSchema,
} from '../../../packages/contracts/src/ledger-correction-reversal.ts';
import {
  LedgerCorrectionContextSchema,
  LedgerCorrectionPreviewSchema,
  LedgerCorrectionResultSchema,
} from '../../../packages/contracts/src/ledger-correction.ts';
import {
  LedgerDeliveryContextSchema,
  LedgerDeliveryPreviewSchema,
  LedgerDeliveryResultSchema,
} from '../../../packages/contracts/src/ledger-delivery.ts';
import {
  OpeningCoveragePreviewSchema,
  OpeningCoverageResultSchema,
} from '../../../packages/contracts/src/ledger-opening-editor.ts';
import {
  LedgerOptionCloseContextSchema,
  LedgerOptionClosePreviewSchema,
  LedgerOptionCloseResultSchema,
} from '../../../packages/contracts/src/ledger-option-close.ts';
import {
  LongOptionContextSchema,
  LongOptionPreviewSchema,
  LongOptionResultSchema,
} from '../../../packages/contracts/src/long-options.ts';
import {
  LedgerOptionOpenContextSchema,
  LedgerOptionOpenPreviewSchema,
  LedgerOptionOpenResultSchema,
} from '../../../packages/contracts/src/ledger-option-open.ts';
import {
  localAccountRecordSchema,
  localAccountViewSchema,
  localFillRecordSchema,
  localOrderRecordSchema,
  localPaperChallengeSchema,
  localPaperOrderListSchema,
  localPaperStatusSchema,
} from '../../../packages/contracts/src/local-paper.ts';
import {
  PushChannelSchema,
  PushReviewSchema,
  PushResultSchema,
} from '../../../packages/contracts/src/notification-push.ts';
import { NotificationFeedSchema } from '../../../packages/contracts/src/notification-delivery.ts';
import {
  NotificationPageSchema,
  NotificationPolicySchema,
  RetentionApplyResultSchema,
  RetentionNoticeSchema,
  RetentionPreviewSchema,
} from '../../../packages/contracts/src/notification-retention.ts';
import { WheelOrderResourcesSchema } from '../../../packages/contracts/src/order-resources.ts';
import { PaperHistoryViewSchema } from '../../../packages/contracts/src/ibkr-history.ts';
import { OrderEditPreviewSchema } from '../../../packages/contracts/src/orders.ts';
import { PersonalCapabilitiesSchema } from '../../../packages/contracts/src/personal-capabilities.ts';
import {
  PersonalDataClearSchema,
  PersonalDataExportSchema,
  PersonalDataPreviewSchema,
} from '../../../packages/contracts/src/personal-data.ts';
import { ReconciliationDetailSchema } from '../../../packages/contracts/src/reconciliation.ts';
import {
  ResearchFollowDraftResultSchema,
  ResearchFollowReportSchema,
  ResearchSharePreviewSchema,
} from '../../../packages/contracts/src/research-follow.ts';
import { ResearchMemoryBookSchema } from '../../../packages/contracts/src/research-memory.ts';
import {
  AllocationDraftResultSchema,
  AllocationListSchema,
  AllocationPlanSchema,
  AllocationReportSchema,
} from '../../../packages/contracts/src/strategy-allocation.ts';
import {
  ArenaDetailResultSchema,
  ArenaHistoryResultSchema,
  ArenaFollowResultSchema,
  ArenaListResultSchema,
} from '../../../packages/contracts/src/strategy-arena.ts';
import {
  StrategyArchiveSchema,
  StrategyMonitorSchema,
} from '../../../packages/contracts/src/strategy-controls.ts';
import { MonitorSessionReportSchema } from '../../../packages/contracts/src/strategy-session.ts';
import { MonitorStatusSchema } from '../../../packages/contracts/src/strategy-monitor-api.ts';
import { StrategyRecordImportResultSchema } from '../../../packages/contracts/src/strategy-records.ts';
import { TaskResultSchema } from '../../../packages/contracts/src/trading-tasks.ts';
import {
  WatchlistPageSchema,
  WatchlistRecordSchema,
} from '../../../packages/contracts/src/watchlist.ts';
import { WheelRollCashReportSchema } from '../../../packages/contracts/src/wheel-roll-cash.ts';
import {
  WheelRollListSchema,
  WheelRollViewSchema,
} from '../../../packages/contracts/src/wheel-roll.ts';
import {
  AccountsSchema,
  AlertEvaluationViewSchema,
  AlertViewSchema,
  BacktestSummaryViewSchema,
  BacktestViewSchema,
  BootstrapSchema,
  CancelChatViewSchema,
  ChatSchema,
  ChatSearchViewSchema,
  ChatsSchema,
  DisplaySettingsSchema,
  FileInspectionViewSchema,
  FileViewSchema,
  InboxSchema,
  JobRunViewSchema,
  JobViewSchema,
  LocalConfirmationViewSchema,
  LogoutViewSchema,
  MonitoringViewSchema,
  NativeSessionViewSchema,
  NotificationViewSchema,
  OrderSchema,
  PortfolioViewSchema,
  ProfileViewSchema,
  SearchViewSchema,
  SessionViewSchema,
  ShareLinkViewSchema,
  SharePreviewViewSchema,
  ShareViewSchema,
  StrategySnapshotViewSchema,
  StrategyViewSchema,
  WatchViewSchema,
} from '../../../packages/contracts/src/workbench-views.ts';
/** Use the matched Hono template, never a client-supplied path as a schema identifier.
 * Single-use challenges and the session are projected by their dedicated route. For SSE
 * the transport validates each page before it emits individual committed events. */
export const responseContracts: ReadonlyMap<string, z.ZodType> = new Map<string, z.ZodType>([
  ['POST /api/human/wheel-rolls/:id/execution-cash', WheelRollCashReportSchema],
  ['GET /api/human/wheel-rolls', WheelRollListSchema],
  ['POST /api/human/wheel-rolls', WheelRollViewSchema],
  ['POST /api/human/wheel-rolls/:id/recheck', WheelRollViewSchema],
  ['GET /api/session', SessionViewSchema],
  ['POST /api/logout', LogoutViewSchema],
  ['GET /api/bootstrap', BootstrapSchema],
  ['GET /api/capabilities/personal', PersonalCapabilitiesSchema],
  ['GET /api/chats', ChatsSchema],
  ['POST /api/chats', ChatSchema],
  ['GET /api/chats/:id', ChatSchema],
  ['PATCH /api/chats/:id', ChatSchema],
  ['POST /api/chats/:id/messages', ChatSchema],
  ['POST /api/chats/:id/cancel', CancelChatViewSchema],
  ['POST /api/chats/:id/recover', ChatSchema],
  ['POST /api/human/broker-read/status', BrokerReadStatusSchema],
  ['POST /api/human/broker-read/connect', BrokerReadStatusSchema],
  ['POST /api/human/broker-read/disconnect', BrokerReadStatusSchema],
  ['GET /api/human/iphone-alerts', ApplePairingSchema],
  ['POST /api/human/iphone-alerts/invite', ApplePairingSchema],
  ['POST /api/human/iphone-alerts/verify', ReceiptStatusSchema],
  ['POST /api/human/iphone-alerts/enroll', ApplePairingSchema],
  ['POST /api/human/iphone-alerts/disconnect', ApplePairingSchema],
  ['POST /api/human/iphone-alerts/preview', PushReviewSchema],
  ['POST /api/human/iphone-alerts/send', PushResultSchema],
  ['GET /api/human/mobile', PhoneAdminSchema],
  ['POST /api/human/mobile/link', PhoneAdminSchema],
  ['POST /api/human/mobile/revoke', PhoneAdminSchema],
  ['POST /api/human/stock-costs/preview', StockBasisPreviewSchema],
  ['POST /api/human/stock-costs/save', StockBasisResultSchema],
  ['POST /api/human/stock-costs/view', StockCostReportSchema],
  ['POST /api/human/long-options/context', LongOptionContextSchema],
  ['POST /api/human/ledger-option-open/context', LedgerOptionOpenContextSchema],
  ['POST /api/human/long-options/preview', LongOptionPreviewSchema],
  ['POST /api/human/ledger-option-open/preview', LedgerOptionOpenPreviewSchema],
  ['POST /api/human/long-options/save', LongOptionResultSchema],
  ['POST /api/human/ledger-option-open/save', LedgerOptionOpenResultSchema],
  ['POST /api/human/ledger-option-close/context', LedgerOptionCloseContextSchema],
  ['POST /api/human/ledger-option-close/preview', LedgerOptionClosePreviewSchema],
  ['POST /api/human/ledger-option-close/save', LedgerOptionCloseResultSchema],
  ['POST /api/human/ledger-delivery/context', LedgerDeliveryContextSchema],
  ['POST /api/human/ledger-delivery/preview', LedgerDeliveryPreviewSchema],
  ['POST /api/human/ledger-delivery/save', LedgerDeliveryResultSchema],
  ['POST /api/human/personal-records/query', PersonalRecordPageSchema],
  ['POST /api/human/personal-records/preview', PersonalRecordPreviewSchema],
  ['POST /api/human/personal-records/export', PersonalRecordExportSchema],
  ['POST /api/human/personal-records/remove', PersonalRecordRemovalSchema],
  ['POST /api/human/personal-data/preview', PersonalDataPreviewSchema],
  ['POST /api/human/personal-data/export', PersonalDataExportSchema],
  ['POST /api/human/personal-data/clear', PersonalDataClearSchema],
  ['POST /api/strategy-research/import', StrategyRecordImportResultSchema],
  ['POST /api/strategy-research/local/preview', StrategyLocalResultSchema],
  ['POST /api/strategy-research/local/save', StrategyLocalResultSchema],
  ['POST /api/strategy-research/list', ArenaListResultSchema],
  ['POST /api/strategy-research/detail', ArenaDetailResultSchema],
  ['POST /api/strategy-research/history', ArenaHistoryResultSchema],
  ['POST /api/strategy-research/follow', ArenaFollowResultSchema],
  ['POST /api/research-memory/read', ResearchMemoryBookSchema],
  ['POST /api/research-memory/entries', ResearchMemoryBookSchema],
  ['PATCH /api/research-memory/entries/:id', ResearchMemoryBookSchema],
  ['POST /api/research-memory/entries/:id/remove', ResearchMemoryBookSchema],
  ['POST /api/research-share/preview', ResearchSharePreviewSchema],
  ['POST /api/research-follow/preview', ResearchFollowReportSchema],
  ['POST /api/research-follow/query', ResearchFollowReportSchema],
  ['POST /api/research-follow/draft', ResearchFollowDraftResultSchema],
  ['GET /api/strategy-allocations', AllocationListSchema],
  ['POST /api/strategy-allocations', AllocationPlanSchema],
  ['POST /api/strategy-allocations/snapshot', AllocationPlanSchema],
  ['POST /api/strategy-allocations/pause', AllocationPlanSchema],
  ['POST /api/strategy-allocations/resume', AllocationPlanSchema],
  ['POST /api/strategy-allocations/run', AllocationReportSchema],
  ['POST /api/strategy-allocations/funding', AllocationFundingReviewSchema],
  ['POST /api/strategy-allocations/draft', AllocationDraftResultSchema],
  ['GET /api/strategy-monitors', MonitorStatusSchema],
  ['POST /api/strategy-monitors', StrategyMonitorSchema],
  ['POST /api/strategy-monitors/session', MonitorSessionReportSchema],
  ['POST /api/strategy-data', StrategySnapshotViewSchema],
  ['POST /api/strategy-monitors/pause', StrategyMonitorSchema],
  ['POST /api/strategy-monitors/resume', StrategyMonitorSchema],
  ['POST /api/strategy-monitors/end', StrategyMonitorSchema],
  ['POST /api/strategy-monitors/replace-snapshot', StrategyMonitorSchema],
  ['POST /api/strategies/archive', StrategyArchiveSchema],
  ['POST /api/chats/:id/turns', ChatJobMetadataSchema],
  ['GET /api/chats/:id/turns', ChatHistoryPageSchema],
  ['GET /api/chats/:id/turns/current', ChatJobMetadataSchema.nullable()],
  ['POST /api/chats/:id/turns/:turnId/cancel', ChatJobMetadataSchema],
  ['POST /api/chats/:id/turns/:turnId/recover', ChatJobMetadataSchema],
  ['GET /api/chats/:id/turns/:turnId/events', ChatJobEventsSchema],
  ['POST /api/positions/reports/:id/contributions', HoldingsReportSchema],
  ['POST /api/positions/reports/:id/read', HoldingsReportSchema],
  ['GET /api/accounts', AccountsSchema],
  ['POST /api/positions/activity', AccountActivitySchema],
  ['POST /api/positions/statement-comparison', StatementComparisonReportSchema],
  ['GET /api/positions/brief', TaskResultSchema],
  ['GET /api/session/account-selection', AccountSelectionSchema],
  ['POST /api/session/account-selection', AccountSelectionSchema],
  ['POST /api/human/conversions/status', ConversionStatusSchema],
  ['POST /api/human/conversions/review', ConversionChallengeSchema],
  ['POST /api/human/conversions/release', ConversionReleasedSchema],
  ['POST /api/human/conversions/confirm', ConversionStatusSchema],
  ['POST /api/human/conversions/reconcile', ConversionStatusSchema],
  ['POST /api/human/amendments/status', AmendmentStatusSchema],
  ['POST /api/human/amendments/review', AmendmentChallengeSchema],
  ['POST /api/human/amendments/confirm', AmendmentStatusSchema],
  ['POST /api/human/amendments/release', AmendmentReleaseResultSchema],
  ['POST /api/human/amendments/reconcile', AmendmentStatusSchema],
  ['POST /api/human/funding/status', TrackingStatusSchema],
  ['POST /api/human/funding/review', TrackingChallengeSchema],
  ['POST /api/human/funding/confirm', TrackingStatusSchema],
  ['POST /api/human/funding/release', TrackingReleaseResultSchema],
  ['GET /api/execution-budgets', ExecutionBudgetListSchema],
  ['POST /api/execution-budgets/check', ProtectionReportSchema],
  ['PUT /api/execution-budgets', SavedExecutionBudgetSchema],
  ['GET /api/watchlist', WatchlistPageSchema],
  ['POST /api/watchlist/predictions', WatchlistRecordSchema],
  ['POST /api/watchlist/:id/remove', WatchlistRecordSchema],
  ['POST /api/human/order-studies/query', OrderStudyPageSchema],
  ['POST /api/human/order-studies/create', OrderStudyViewSchema],
  ['POST /api/human/order-studies/check', OrderStudyViewSchema],
  ['POST /api/human/order-studies/cancel', OrderStudyViewSchema],
  ['POST /api/local-conditions/query', ConditionalWorkspacePageSchema],
  ['POST /api/human/local-conditions', ConditionalWorkspaceRecordSchema],
  ['POST /api/human/local-conditions/:id/cancel', ConditionalWorkspaceRecordSchema],
  ['POST /api/human/local-conditions/:id/evaluate', ConditionalWorkspaceResultSchema],
  ['GET /api/local-paper/status', localPaperStatusSchema],
  ['GET /api/local-paper/accounts', z.array(localAccountViewSchema)],
  ['POST /api/local-paper/accounts', localAccountRecordSchema],
  ['GET /api/local-paper/accounts/:id/orders', localPaperOrderListSchema],
  ['POST /api/human/local-paper/preview', localPaperChallengeSchema],
  ['POST /api/human/local-paper/:id/confirm', LocalConfirmationViewSchema],
  ['POST /api/human/local-paper/:id/cancel', localOrderRecordSchema],
  ['POST /api/human/local-paper/:id/fills', localFillRecordSchema],
  ['GET /api/inbox/notifications', NotificationFeedSchema],
  ['GET /api/inbox/push', PushChannelSchema],
  ['POST /api/human/notification-push/preview', PushReviewSchema],
  ['POST /api/human/notification-push/send', PushResultSchema],
  ['GET /api/inbox', InboxSchema],
  ['POST /api/inbox/:id/read', NotificationViewSchema],
  ['POST /api/human/execution-resolutions/preview', ExecutionResolutionPreviewSchema],
  ['POST /api/human/execution-resolutions/apply', ExecutionResolutionRecordSchema],
  ['POST /api/reconciliations/:id/query', ReconciliationDetailSchema],
  ['POST /api/human/reconciliations', ReconciliationDetailSchema],
  ['POST /api/human/reconciliations/:id/review', ReconciliationDetailSchema],
  ['GET /api/inbox/notices', NotificationPageSchema],
  ['GET /api/inbox/retention', NotificationPolicySchema],
  ['PATCH /api/inbox/retention', NotificationPolicySchema],
  ['GET /api/inbox/retention/preview', RetentionPreviewSchema],
  ['POST /api/inbox/retention/archive', RetentionApplyResultSchema],
  ['POST /api/inbox/notices/:id/restore', RetentionNoticeSchema],
  ['GET /api/settings', DisplaySettingsSchema],
  ['PATCH /api/settings', DisplaySettingsSchema],
  ['GET /api/order-drafts', z.array(OrderSchema)],
  ['POST /api/order-drafts', OrderSchema],
  ['GET /api/order-drafts/:id', OrderSchema],
  ['GET /api/orders/:id', OrderSchema],
  ['POST /api/order-drafts/:id/edit-preview', OrderEditPreviewSchema],
  ['PATCH /api/order-drafts/:id', OrderSchema],
  ['POST /api/order-drafts/:id/preview', OrderSchema],
  ['POST /api/order-drafts/:id/discard', OrderSchema],
  ['POST /api/orders/:id/refresh', OrderSchema],
  ['POST /api/human/orders/:id/history', PaperHistoryViewSchema],
  ['POST /api/human/orders/:id/replacement/plan', OrderSchema],
  ['POST /api/human/orders/:id/replacement/draft', OrderSchema],
  ['POST /api/human/order-drafts/:id/resources', WheelOrderResourcesSchema],
  ['POST /api/human/order-drafts/:id/challenge', HumanChallengeSchema],
  ['POST /api/human/order-drafts/:id/release', HumanReleaseResultSchema],
  ['POST /api/human/order-drafts/:id/confirm', OrderSchema],
  ['POST /api/tasks/research_market', TaskResultSchema],
  ['POST /api/tasks/assess_position', TaskResultSchema],
  ['POST /api/tasks/suggest_cc_roll', TaskResultSchema],
  ['POST /api/tasks/suggest_csp', TaskResultSchema],
  ['POST /api/tasks/design_strategy', TaskResultSchema],
  ['POST /api/tasks/backtest_strategy', TaskResultSchema],
  ['POST /api/tasks/draft_order', TaskResultSchema],
  ['POST /api/tasks/reconcile_account', TaskResultSchema],
  ['POST /api/tasks/research_prediction', TaskResultSchema],
  ['POST /api/tasks/prepare_portfolio_brief', TaskResultSchema],
  ['POST /api/chats/:id/strategies/query', ConversationStrategiesSchema],
  ['GET /api/files', z.array(FileViewSchema)],
  ['POST /api/files', FileViewSchema],
  ['GET /api/files/:id', FileViewSchema],
  ['POST /api/files/:id/inspect-events', FileInspectionViewSchema],
  ['POST /api/chats/:id/export', FileViewSchema],
  ['GET /api/portfolios', z.array(PortfolioViewSchema)],
  ['POST /api/portfolios', PortfolioViewSchema],
  ['GET /api/portfolios/:id', PortfolioViewSchema],
  ['GET /api/strategies', z.array(StrategyViewSchema)],
  ['GET /api/strategies/:id', StrategyViewSchema],
  ['GET /api/backtests', z.array(BacktestSummaryViewSchema)],
  ['GET /api/backtests/:id', BacktestViewSchema],
  ['GET /api/monitoring', MonitoringViewSchema],
  ['POST /api/monitoring/alerts', AlertViewSchema],
  ['PATCH /api/monitoring/alerts/:id', AlertViewSchema],
  ['POST /api/monitoring/alerts/:id/evaluate', AlertEvaluationViewSchema],
  ['PUT /api/monitoring/orders/:id', WatchViewSchema],
  ['POST /api/monitoring/jobs', JobViewSchema],
  ['PATCH /api/monitoring/jobs/:id', JobViewSchema],
  ['POST /api/monitoring/jobs/:id/run', JobRunViewSchema],
  ['GET /api/profile', ProfileViewSchema],
  ['PATCH /api/profile', ProfileViewSchema],
  ['POST /api/human/ledger-corrections/reversal/context', LedgerCorrectionReversalContextSchema],
  ['POST /api/human/ledger-corrections/reversal/preview', LedgerCorrectionReversalPreviewSchema],
  ['POST /api/human/ledger-corrections/reversal/save', LedgerCorrectionReversalResultSchema],
  ['POST /api/human/ledger-corrections/context', LedgerCorrectionContextSchema],
  ['POST /api/human/ledger-corrections/preview', LedgerCorrectionPreviewSchema],
  ['POST /api/human/ledger-corrections/save', LedgerCorrectionResultSchema],
  ['POST /api/human/ledger-opening/preview', OpeningCoveragePreviewSchema],
  ['POST /api/human/ledger-opening/save', OpeningCoverageResultSchema],
  ['GET /api/ledger-bindings', LedgerBindingReportSchema],
  ['POST /api/human/ledger-bindings', LedgerBindingResultSchema],
  ['POST /api/human/ledger-bindings/:symbol/unbind', LedgerBindingResultSchema],
  ['GET /api/workspace/chats/search', ChatSearchViewSchema],
  ['POST /api/chats/:id/fork', ChatSchema],
  ['POST /api/chats/:id/trash', ChatSchema],
  ['POST /api/chats/:id/restore', ChatSchema],
  ['GET /api/chats/:id/native', NativeSessionViewSchema],
  ['POST /api/chats/:id/native-export', FileViewSchema],
  ['POST /api/chats/:id/feedback', ChatFeedbackRecordSchema],
  ['POST /api/shares/preview', SharePreviewViewSchema],
  ['POST /api/shares', ShareLinkViewSchema],
  ['GET /api/shares', z.array(ShareViewSchema)],
  ['POST /api/shares/:id/revoke', ShareViewSchema],
  ['POST /api/search', SearchViewSchema],
]);
