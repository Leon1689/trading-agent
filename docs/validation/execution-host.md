# Typed order and simulation hosts

2026-12-06 · design v57 · S094. Local isolated evidence.

`order-host.ts` retains the TradeFlow class/methods and delegates to existing OrderApplication ports; human review/confirm/discard remain separate. `simulation-host.ts` retains PaperExecution, its exact config metadata and own bound method closures, and composes conditional simulation with only validate/preview ports. moneyCents retains the original string/number domain rules. No order transition, approval, transaction or execution action was added.

The typed main host now constructs these classes directly. service.js shrinks 17→11 lines; trade-flow.js 70→2 and paper.js 25→2 re-export the same classes; conditional-paper.js 15→8 preserves its constructor-return behavior. Schema/configuration, registry and public-error adapters remain at the top-level bridge. Configuration I/O and remaining entry adapters still need migration; this does not complete E01.

Two new regressions verify shared class identity/default write refusal and receiver-independent own simulation methods/config/money behavior. 1013 full tests and 63 execution/local-simulation/conditional/API tests pass, with types/lint/format, 372 scoped TS files/zero direct whole-service injections and the 210-module build. Existing approval/forgery/replay/expiry/warning, unknown-result/no-resubmit, partial-fill/reservation, OCO and transaction rollback cases continue to pass against fake gateways.

The isolated official-SDK browser research flow completed four native tools and assess_position with old dispatch disabled. Desktop/390px screenshots were inspected; reload with explicit grants read saved results without extra calls. Six synthetic provider calls, one completed job, no orders or real external requests. Human approval counterexamples were covered by API/service tests, not claimed as this browser flow. 34/114 conditions remain VERIFIED and 80 incomplete; native capabilities, independent permissions and human-only PAPER approval remain, with LIVE unauthorized.
