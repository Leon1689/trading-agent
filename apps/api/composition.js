import { composeApiPorts } from './src/composition-root.ts';
import { errorBody } from '../../packages/trading/errors.js';

/** Compatibility host selection only. Typed composition owns all HTTP capability bindings. */
export function createApiPorts(runtime) {
  const service = runtime.service;
  return composeApiPorts({
    config: runtime.config,
    brokerReadConnection: service.brokerReadConnection.control,
    store: service.store,
    now: service.now,
    readLedger: () => runtime.ledger.view(),
    personalJournal: runtime.personalJournal === true,
    stockBasis: {
      previewStockBasis: (input, signal) => runtime.ledger.previewStockBasis(input, signal),
      saveStockBasis: (input, signal) => runtime.ledger.saveStockBasis(input, signal),
    },
    longOption: {
      longOptionContext: (input, signal) => runtime.ledger.longOptionContext(input, signal),
      previewLongOption: (input, signal) => runtime.ledger.previewLongOption(input, signal),
      saveLongOption: (input, signal) => runtime.ledger.saveLongOption(input, signal),
    },

    ledgerOptionOpen: {
      optionOpenContext: (input, signal) => runtime.ledger.optionOpenContext(input, signal),
      previewOptionOpen: (input, signal) => runtime.ledger.previewOptionOpen(input, signal),
      saveOptionOpen: (input, signal) => runtime.ledger.saveOptionOpen(input, signal),
    },

    ledgerOptionClose: {
      optionCloseContext: (input, signal) => runtime.ledger.optionCloseContext(input, signal),
      previewOptionClose: (input, signal) => runtime.ledger.previewOptionClose(input, signal),
      saveOptionClose: (input, signal) => runtime.ledger.saveOptionClose(input, signal),
    },
    ledgerDelivery: {
      deliveryContext: (input, signal) => runtime.ledger.deliveryContext(input, signal),
      previewDelivery: (input, signal) => runtime.ledger.previewDelivery(input, signal),
      saveDelivery: (input, signal) => runtime.ledger.saveDelivery(input, signal),
    },
    ledgerCorrections: {
      correctionReversalContext: (input, signal) =>
        runtime.ledger.correctionReversalContext(input, signal),
      previewCorrectionReversal: (input, signal) =>
        runtime.ledger.previewCorrectionReversal(input, signal),
      saveCorrectionReversal: (input, signal) =>
        runtime.ledger.saveCorrectionReversal(input, signal),
      correctionContext: (input, signal) => runtime.ledger.correctionContext(input, signal),
      previewCorrection: (input, signal) => runtime.ledger.previewCorrection(input, signal),
      saveCorrection: (input, signal) => runtime.ledger.saveCorrection(input, signal),
    },
    ledgerOpening: {
      previewOpeningCoverage: (input, signal) =>
        runtime.ledger.previewOpeningCoverage(input, signal),
      saveOpeningCoverage: (input, signal) => runtime.ledger.saveOpeningCoverage(input, signal),
    },
    capabilities: () => service.capabilities(),
    framework: runtime.framework,
    runnerAvailable: !!service.runner,
    failure: errorBody,
    inventory: () => service.taskRuntime.inventory(),
    accounts: service.accounts,
    holdingsReports: service.holdingsReports,
    conversations: service.conversations,
    preferences: service.preferences,
    inbox: service.inbox,
    chatTurns: service.chatTurns,
    chatJobs: service.chatJobs,
    workspace: service.workspace,
    researchMemory: service.researchMemory,
    watchlist: service.watchlist,
    files: service.files,
    portfolios: service.portfolios,
    alerts: service.alerts,
    assistantJobs: service.assistantJobs,
    orderMonitor: service.orderMonitor,
    reconciliation: service.reconciliation,
    paper: service.paper,
    conditions: service.conditions,
    orders: service.trades.application,
    humanOrders: service.trades.application.human,
    tasks: service.taskRuntime.tasks,
    library: service.taskRuntime.library,
    strategyControls: service.taskRuntime.strategyControls,
    strategyAllocation: service.taskRuntime.strategyAllocation,
  });
}
