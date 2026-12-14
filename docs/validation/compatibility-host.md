# Compatibility and background host split

Date: 2026-12-06. Scope: local S046 migration; no external model, market or brokerage connection or order submission.

TradingService.dispatch has been removed. The remaining execute facade is confined to old clients. Thirteen typed compatibility groups preserve all 122 catalog operations and reject missing, duplicate and undeclared mappings at startup. Inputs and caller context are validated before execution; untrusted legacy open fields cannot carry cyclic/non-JSON values, nonfinite numbers or prototype keys. Feature services still validate their own business contracts. A generic compatibility route is never exposed as a model tool.

Ledger reads/proposals now use an explicit proposal-only use case. Legacy feedback resolves the current chat revision and uses the existing transactional ChatFeedbackService, including the busy/deleted check and audit rollback. Historical rows are not rewritten. BackgroundWorkService receives only named observation/reminder/draft ports, honors independent switches, reports individual brief errors, and stops later services on cancellation.

Validation performed:

- `npm test`: 723 passed, zero skipped or failed. Existing legacy-client, provider, ledger, order, native sandbox, UI, migration and isolated-package tests retained.
- New compatibility/background tests: 8 passed. Exact 122-name equality; startup mapping failures; all human-only catalog operations deny model identity; invalid identity/scopes; cyclic/nonfinite/prototype input; chat binding and cancellation; model preview token removal; ledger proposals cannot commit; feedback audit failure rollback; independent background switches and cancellation.
- Actual Hono composition tests poison both TradingService.execute and CompatibilityBoundary.execute. Conversation, files, strategy tasks, portfolio, feedback, search and sharing still succeed through named services.
- Strict TypeScript, lint, architecture (217 files, zero whole-service injections) and React build passed.
- Browser fixture uses the real Pi session implementation with a synthetic model stream. With both compatibility entry points disabled, chat completes and refresh restores it without a second model call. Three navigation areas remain reachable. This is local regression evidence, not a real-model integration test.

A02 is verified for its original criterion: the primary request chain avoids the string bus and all old operations have explicit migration ownership with regression evidence. This does not certify all TypeScript conversion, all 70 BOBBY user journeys, or external integration. E01/A01/A03 remain in progress: catalog metadata, providers, runtime assembly and ledger-host work still require migration/review. Pi native abilities, independent permissions and per-order Human in the loop are preserved. Default remains READ_ONLY, authorized broker execution remains IBKR PAPER/DU only, LIVE remains unauthorized.
