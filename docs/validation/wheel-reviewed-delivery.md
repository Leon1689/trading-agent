# Reviewed Wheel delivery and stock cash impact

S150 · 2026-12-09 · design v111. Isolated SQLite/Hono/React synthetic inputs only. No real account, model, credentials, orders or broker cash mutations.

## Implemented behavior and limits

The React ledger-binding area offers a human-reviewed delivery workflow for a whole open CC/CSP trade, with explicitly reconciled standard stock deliverable/multiplier, date, per-share strike, total stock fee, unique per-account event reference and source note. CC additionally requires the actual delivered batch's nominal cost, never an average prefill. Partial contract assignments must first be reconciled and split; this batch does not implement partial-contract allocation or adjusted/non-stock deliverables.

Preview shows before/after N/P/Q and personal cost. CC uses N−A+max(A−qK,0)+F for remaining shares; fees stay outside max, profits do not transfer, full liquidation sets N=0 and C=null. CSP adds qK+stock fees to N/Q and shows an equal cash debit. P stays unchanged. Stock cash is exact integer cents calculated from the reviewed delivery, not a broker cash balance or completed reconciliation. Quantity changes use integer microshares with range/round-trip checks.

The digest covers complete original ledger bytes, ledger source UUID, revision, binding version and all inputs. Two explicit human checks include actual completed settlement. Saving holds the business database binding lock while a separate ledger transaction updates stock, trade assignment, immutable history and outbox. No business-store write is part of that outer lock; authoritative delivery/audit are atomic in the ledger. Wrong account/currency/allowlist/version, binding ABA, changed content/input, future/out-of-order dates, duplicate account-event identities and known cross-account delivery history reject. Historical records without new source evidence remain unchanged/unknown. Legacy assignment/draft entry points remain supported.

Strict delivery audit payloads project idempotently into business events with both ledger and broker scopes. Source evidence is labeled HUMAN_RECONCILED, never broker-verified. Rebinding is needed after ledger revision changes. Dedicated undo/conflict adjudication, true broker delivery identities and complete cash reconciliation are outstanding.

## Executed checks

- Eleven vertical tests (6 ledger,4 real Hono,1 SSR), plus3 existing outbox tests =14 focused. Cover C=51, fee outside max, profit/full liquidation, CSP equal cash debit and unchanged P, actual-delivery confirmation, digest/input/raw-byte changes, future/order dates, duplicate and cross-account identity, failed commit atomic rollback, import/reopen preservation, exact microshares, cookies/Origin/CSRF/scopes, account/binding ABA, holding the binding lock during ledger commit, and complete runtime restart/projector replay exactly once with both scopes.
- Final full project suite:1557 passed,0 failed/skipped. Build/type/architecture/lint passed; complete check/design and strict completion logs are archived separately. The114-item complete gate remains exit1 with52 incomplete requirements.
- Browser: one shared login across2 tabs; unbind/rebind invalidates an old CC delivery preview. Refresh and new review save CC N5600/Q100/P500/C51 with cash+5400. Rebind PUT, preview and save CSP from0 shares to100, N4005/P100/C39.05, cash−4005 including5 stock fee. Both assignments have unique human evidence/outbox entries; no broker snapshots or orders. Browser desktop/390px screenshots inspected, document390 and table312; state/source survives complete service restart and UI readback.
- Corrected failures: an import test initially attempted merging into a conflicting populated ledger and was changed to a fresh ledger; application type-only zod import was moved to contract-derived types; nullable display formatting was corrected. Initial source readback was interrupted by early QA server shutdown. Actual restart then exposed the strict projector's missing delivery field; fixed with a strict audit schema and a complete-runtime reopen/replay regression, without weakening the guard. Final restart/readback succeeded.

W05/W07/F16 remain IN_PROGRESS. Original acceptance texts and states are unchanged. Actual repository was not staged, committed or pushed.
