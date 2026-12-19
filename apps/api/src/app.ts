import { registerPhoneAlerts } from './routes/iphone-alerts.ts';
import { registerPhoneLink } from './routes/phone-link.ts';
import { registerStockCostRoutes } from './routes/stock-costs.ts';
import { registerOrderStudyRoutes } from './routes/order-study.ts';
import { registerPersonalRecordRoutes } from './routes/personal-records.ts';
import { matchedRoutes } from 'hono/route';
import { validRequestTarget } from '../../../packages/contracts/src/http-parameters.ts';
import { registerLongOptionRoutes } from './routes/long-options.ts';
import { registerLedgerOptionOpenRoutes } from './routes/ledger-option-open.ts';
import { registerLedgerOptionCloseRoutes } from './routes/ledger-option-close.ts';
import { registerConditionalWorkspaceRoutes } from './routes/conditional-workspace.ts';
import { registerWheelRollRoutes } from './routes/wheel-roll.ts';
import { requestDiagnostics } from './request-diagnostics.ts';
import { registerLedgerDeliveryRoutes } from './routes/ledger-delivery.ts';
import { registerBrokerReadConnectionRoutes } from './routes/broker-read-connection.ts';
import { registerAccountSelectionRoutes } from './routes/account-selection.ts';
import { registerPersonalDataRoutes } from './routes/personal-data.ts';
import { registerLedgerCorrectionRoutes } from './routes/ledger-corrections.ts';
import { registerLedgerOpeningRoutes } from './routes/ledger-opening.ts';
import { registerResearchFollowRoutes } from './routes/research-follow.ts';
import { registerReconciliationRoutes } from './routes/reconciliation.ts';
import { registerStrategyAllocationRoutes } from './routes/strategy-allocation.ts';
import { registerPaperConversions } from './routes/paper-conversions.ts';
import { registerAmendments } from './routes/paper-amendments.ts';
import { registerFundingTrackingRoutes } from './routes/funding-tracking.ts';
import { registerExecutionBudgetRoutes } from './routes/execution-budgets.ts';
import { registerStrategyArenaRoutes } from './routes/strategy-arena.ts';
import { registerNotificationPushRoutes } from './routes/notification-push.ts';
import { registerNotificationRetentionRoutes } from './routes/notification-retention.ts';
import { registerPersonalCapabilitiesRoutes } from './routes/personal-capabilities.ts';
import { registerResearchMemoryRoutes } from './routes/research-memory.ts';
import { registerLocalPaperRoutes } from './routes/local-paper.ts';
import { registerWatchlistRoutes } from './routes/watchlist.ts';
import { registerStrategyControlRoutes } from './routes/strategy-controls.ts';
import { Hono } from 'hono';
import { ApiFailure, failureResponse, readJson, success } from './http.ts';
import { WorkspaceSearchInputSchema } from '../../../packages/contracts/src/workspace-search.ts';
import type { ApiEnv } from './http.ts';
import type { TradingApiPorts } from './ports.ts';
import { BrowserSessions } from './security.ts';
import type { BrowserSecurityOptions } from './security.ts';
import { registerChatJobRoutes } from './routes/chat-jobs.ts';
import { bindChatAccount } from './routes/chat-context.ts';
import { registerChatRoutes } from './routes/chats.ts';
import { registerOrderRoutes } from './routes/orders.ts';
import {
  registerInboxRoutes,
  registerPositionRoutes,
  registerSettingsRoutes,
} from './routes/resources.ts';
import { registerTaskRoutes } from './routes/tasks.ts';
import { registerLibraryRoutes } from './routes/library.ts';
import { registerMonitoringRoutes, registerProfileRoutes } from './routes/monitoring.ts';
import { registerLedgerBindingRoutes } from './routes/ledger-bindings.ts';
import { registerWorkspaceRoutes } from './routes/workspace.ts';
import { registerPublicShareRoute, registerShareRoutes } from './routes/shares.ts';

export function createTradingApi(options: {
  ports: TradingApiPorts;
  security: BrowserSecurityOptions;
}): Hono<ApiEnv> {
  const { ports } = options;
  const sessions = new BrowserSessions(options.security);
  const app = new Hono<ApiEnv>();
  app.onError((error, context) => failureResponse(error, context));
  app.use('*', sessions.boundary);
  sessions.registerLogin(app);
  if (ports.shares) registerPublicShareRoute(app, ports.shares);
  app.use('*', sessions.authenticate);
  app.use('*', requestDiagnostics(ports.requestAudit, sessions.now));
  app.use('/api/*', async (context, next) => {
    if (
      matchedRoutes(context).some(
        (entry) => entry.method !== 'ALL' && entry.path.startsWith('/api/'),
      ) &&
      !validRequestTarget(context.req.method, new URL(context.req.url))
    ) {
      throw new ApiFailure('VALIDATION_FAILED', 'Invalid path or unexpected query parameters.');
    }
    await next();
  });
  if (ports.wheelRolls) registerWheelRollRoutes(app, ports.wheelRolls, sessions.requestBytes);
  sessions.registerSession(app);
  registerPhoneAlerts(
    app,
    ports.phoneAlerts,
    sessions.requestBytes,
    ports.phone && ports.phoneAlerts?.exchange
      ? (session) => ports.phone?.admin(session).origin ?? null
      : undefined,
  );
  registerPhoneLink(app, ports.phone, sessions.requestBytes);
  app.get('/api/bootstrap', async (context) =>
    success(context, await ports.bootstrap(context.get('human'))),
  );
  if (ports.personalCapabilities)
    registerPersonalCapabilitiesRoutes(app, ports.personalCapabilities);
  registerChatRoutes(app, ports.chats, sessions.requestBytes);
  if (ports.brokerReadConnection)
    registerBrokerReadConnectionRoutes(app, ports.brokerReadConnection, sessions.requestBytes);
  if (ports.stockCosts) registerStockCostRoutes(app, ports.stockCosts, sessions.requestBytes);
  if (ports.longOption) registerLongOptionRoutes(app, ports.longOption, sessions.requestBytes);
  if (ports.ledgerOptionOpen)
    registerLedgerOptionOpenRoutes(app, ports.ledgerOptionOpen, sessions.requestBytes);
  if (ports.ledgerOptionClose)
    registerLedgerOptionCloseRoutes(app, ports.ledgerOptionClose, sessions.requestBytes);
  if (ports.ledgerDelivery)
    registerLedgerDeliveryRoutes(app, ports.ledgerDelivery, sessions.requestBytes);
  if (ports.personalRecords)
    registerPersonalRecordRoutes(app, ports.personalRecords, sessions.requestBytes);
  if (ports.personalData)
    registerPersonalDataRoutes(app, ports.personalData, sessions.requestBytes);
  if (ports.strategyArena)
    registerStrategyArenaRoutes(app, ports.strategyArena, sessions.requestBytes);
  if (ports.researchMemory)
    registerResearchMemoryRoutes(app, ports.researchMemory, sessions.requestBytes);
  if (ports.researchFollow)
    registerResearchFollowRoutes(app, ports.researchFollow, sessions.requestBytes);
  if (ports.strategyAllocation)
    registerStrategyAllocationRoutes(app, ports.strategyAllocation, sessions.requestBytes);
  if (ports.strategyControls)
    registerStrategyControlRoutes(app, ports.strategyControls, sessions.requestBytes);
  if (ports.chatJobs) registerChatJobRoutes(app, ports.chatJobs, sessions.requestBytes);
  registerPositionRoutes(app, ports.positions, sessions.requestBytes);
  registerAccountSelectionRoutes(app, ports.positions, sessions.requestBytes);
  if (ports.paperConversions)
    registerPaperConversions(app, ports.paperConversions, sessions.requestBytes);
  if (ports.paperAmendments) registerAmendments(app, ports.paperAmendments, sessions.requestBytes);
  if (ports.fundingTracking)
    registerFundingTrackingRoutes(app, ports.fundingTracking, sessions.requestBytes);
  if (ports.executionBudgets)
    registerExecutionBudgetRoutes(app, ports.executionBudgets, sessions.requestBytes);
  if (ports.watchlist) registerWatchlistRoutes(app, ports.watchlist, sessions.requestBytes);
  if (ports.orderStudies) registerOrderStudyRoutes(app, ports.orderStudies, sessions.requestBytes);
  if (ports.conditionalWorkspace)
    registerConditionalWorkspaceRoutes(app, ports.conditionalWorkspace, sessions.requestBytes);
  if (ports.localPaper)
    registerLocalPaperRoutes(app, ports.localPaper, sessions.requestBytes, sessions.now);
  registerInboxRoutes(app, ports.inbox, sessions.requestBytes);
  if (ports.reconciliation)
    registerReconciliationRoutes(app, ports.reconciliation, sessions.requestBytes);
  if (ports.notificationPush)
    registerNotificationPushRoutes(app, ports.notificationPush, sessions.requestBytes);
  if (ports.notificationRetention)
    registerNotificationRetentionRoutes(app, ports.notificationRetention, sessions.requestBytes);
  registerSettingsRoutes(app, ports.settings, sessions.requestBytes);
  registerOrderRoutes(app, ports.orders, ports.humanOrders, sessions.requestBytes, sessions.now);
  registerTaskRoutes(app, ports.tasks, ports.chats, sessions.requestBytes);
  if (ports.library) registerLibraryRoutes(app, ports.library, sessions.requestBytes);
  if (ports.monitoring) registerMonitoringRoutes(app, ports.monitoring, sessions.requestBytes);
  if (ports.profile) registerProfileRoutes(app, ports.profile, sessions.requestBytes);
  if (ports.ledgerCorrections)
    registerLedgerCorrectionRoutes(app, ports.ledgerCorrections, sessions.requestBytes);
  if (ports.ledgerOpening)
    registerLedgerOpeningRoutes(app, ports.ledgerOpening, sessions.requestBytes);
  if (ports.ledgerBindings)
    registerLedgerBindingRoutes(app, ports.ledgerBindings, sessions.requestBytes);
  if (ports.workspace) registerWorkspaceRoutes(app, ports.workspace, sessions.requestBytes);
  if (ports.shares) registerShareRoutes(app, ports.shares, sessions.requestBytes);
  if (ports.search)
    app.post('/api/search', async (context) =>
      success(
        context,
        await ports.search!.run(
          await readJson(context, WorkspaceSearchInputSchema, sessions.requestBytes),
          bindChatAccount(context).human,
        ),
      ),
    );
  app.notFound((context) =>
    failureResponse(
      new ApiFailure('NOT_FOUND', 'This endpoint or method is not supported.', 404),
      context,
    ),
  );
  return app;
}
