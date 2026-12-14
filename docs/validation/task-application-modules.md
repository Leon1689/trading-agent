# Task application module validation

2026-12-06 · design v16 · S053. Local tests and synthetic model only.


## Task application modules (2026-12-06, S053)

The former1,894-line trading-tasks.ts is now an87-line explicit composition root. Eight task modules implement ten use cases; four shared modules own account reads, valuation, task-state/value helpers and the validated result wrapper. No task factory receives the entire dependency container. Research gets market/documents/calculations, Wheel gets market/calculations/clock plus narrow account/valuation services, strategies get their repository, order drafting gets only the draft/query/preview port, predictions get their read provider, and portfolio/reconciliation receive only the snapshot method they use. There is no submit/approve capability or universal operation-name input.

| Module under packages/application/src/tasks | Owner / injected capabilities |
|---|---|
| market-research.ts | Market/document research and explicit deterministic calculation |
| wheel.ts | assess_position, suggest_cc_roll, suggest_csp; confirmed account/ledger evidence |
| strategy.ts | Versioned strategy clarification/save; does not start monitoring |
| backtest.ts | Fixed-version/data rule and portfolio backtest; explicit archive request |
| order-draft.ts | Draft/query/contract search/preview; cannot confirm or submit |
| reconciliation.ts | Snapshot and ledger comparison; no ledger commit |
| prediction.ts | Read-only event and selected-result depth |
| portfolio-brief.ts | Fixed snapshots, currency-separated totals and optional news |
| account-reader.ts / valuation.ts | Shared account/ledger identity checks and deterministic pricing |
| common.ts / wrapper.ts | Typed task state, JSON validation, scopes, cancellation, result schema and errors |

All19 extracted function bodies match the previous implementation after AST printing without comments. The intentional shared-helper change replaces an unchecked JSON type assertion with the existing credential-aware zod boundary; nested credential/nonfinite/cyclic/non-JSON values are covered. TradingTaskError's public re-export retains class identity. Existing schemas, task names, effects and permissions remain unchanged. Source extraction parity is supporting evidence, not a substitute for behavior tests.

749 full local tests including standalone tarball imports,54 task regressions,251-file TypeScript architecture with zero whole-service injections, strict types/lint/format and173-module React build pass. Browser uses the real Pi session and synthetic model: actual assess_position produces BS Call10.450583572185565 and Delta0.6368306511756191; card rounds only display, JSON keeps precision. Actual inventory remains10, refresh does not add to2 model calls,390px fits. Legacy execute/compatibility are deliberately poisoned in the fixture. No external calls or orders.

This finishes decomposition of this task file, not all runtime/composition/catalog/ledger-host JS or all BOBBY journeys. Pi native capabilities, four base tools, independent scopes and interface-only Human in the loop remain.25 VERIFIED/60 IN_PROGRESS/29 TODO,89 incomplete;114 acceptance texts,29 trace rows,70 capabilities and122 operations remain. See validation/task-application-modules.md.
