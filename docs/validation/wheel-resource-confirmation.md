# Wheel resource confirmation and cash reserve reconciliation

2026-12-09 · S146 · design v107

This increment addresses two concrete gaps in W03/W04 and preserves the original 114 acceptance conditions. It does not close the complete account/obligation/settlement loop. W03/W04/W08/F70 remain IN_PROGRESS.

## Reproduced gap and transaction behavior

With no personal execution budget configured, two independently reviewed CC cards could each use the same confirmed 100-share scenario and then submit one 100-share contract. A per-order approval version did not detect another order submitted after that review. A personal allocation ceiling is not a brokerage balance and must not be required merely to detect this race.

`OrderApplication` now captures a deterministic version of other submitted local order records in the same account during SUBMIT/REPLY review. Before consuming approval, the existing synchronous transaction reads and compares that state again. A change rejects the card with `ACCOUNT_RESOURCES_CHANGED`; it does not consume the application approval, reserve funds or call the gateway. The HTTP transport challenge remains one-use, so the person must refresh and review again. Network requests remain outside the transaction.

The version includes record revisions, immutable identities, economic fields and observed receipts. It catches changes that later restore the same economic values (ABA), partial fills, cancellation and legacy terminal receipts. Other accounts and ordinary unsubmitted draft edits are excluded. Cancellation and declining warnings remain available. The SQL query is account-scoped and separate from the 200-row UI list; exceeding 20,000 records fails closed. Duplicate identities or inconsistent persisted records are not silently repaired. Existing approvals lacking the version require a new review.

The confirmation card shows the account, review time and count of other submitted records, and explains the refresh requirement. This is a local record-change guard: it does not calculate a brokerage available balance, reconcile external orders, subtract historical orders a second time, or certify that new human input is accurate. Merely reviewing again is not proof of reconciliation.

## Available cash and already-deducted reserves

The existing gross-settled calculation remains:

`requiredCash = existing Put demand + proposed Put demand + one buffer + total estimated fees`.

For `AVAILABLE`, the caller must explicitly confirm settled-only cash and provide `cash.deductedReserves`, including an explicit empty list when none exist. Every reserve has an existing obligation ID, currency and exact amount. Only an existing, verified, same-currency Put can supply credit; the credit cannot exceed that Put's assignment demand. A matching duplicate is counted once, conflicting duplicates are rejected. Candidate, missing, CC, unknown-deliverable, unknown-multiplier, wrong-currency and excessive reserve entries leave coverage unknown. Gross cash supplied with a nonempty deducted-reserve list is also unknown.

`requiredFromProvidedCash = requiredCash − verified deducted existing reserves`.

`remaining = supplied available cash − requiredFromProvidedCash`.

Partial collateral credit leaves the rest of the liability payable. Fees and the buffer never receive this credit; future premium, financing and unverified FX cannot supply it. Fixed-point arithmetic retains six decimal places. This is deterministic scenario reconciliation of explicitly supplied evidence, not a claim that the reserve data was fetched or verified with a broker.

The research form and human CSP form expose the reserve evidence, with no prechecked acknowledgements. New human obligation rows can carry an explicit unique ID; the previous five-column input remains readable. The result separately displays gross requirement, already-deducted reserves, requirement against supplied cash, deficit and per-obligation credit. JSON export retains exact amounts.

## Existing CC deliverables

An existing CC on the requested underlying now requires an explicitly verified standard deliverable before its coverage can contribute to a known available-share figure. Unknown deliverables preserve null coverage and manual review. Partial close/roll scenarios retain this requirement for the remaining old leg. A verified non-100 multiplier is preserved rather than replaced with 100.

## Behavior evidence

- `execution-budget.test.js`: unconfigured-budget CC/CSP duplicate review race; separate SQLite connections, restart, account isolation, draft edits, partial/terminal observations, cancellation, legacy approvals/receipts, ABA changes, unknown CC deliverables and exact multipliers.
- `order-flow.test.js`: real Hono/TradeFlow/SQLite route behavior, safe 409 with trace ID, no second gateway write, consumed HTTP challenge and fresh review.
- `wheel-cash-reserves.test.js`: gross/available equivalence, partial reserve credit, six-decimal shortfall, one fee/buffer, no future premium, duplicate/conflicting identity, currency and settlement failures, unchanged ten-task entry and no submission authority.
- Web input/render tests: explicit reserve scope, exact strings and IDs, no inferred zeros, UNKNOWN display and safe confirmation summary.
- Browser, independent homes and synthetic local services: one explicit UI stock submission; a stale card in another tab rejected after the submitted record changed; authority refresh and review show one other record. Desktop and 390px layouts inspected. The gateway received one synthetic POST.
- Browser CSP research: supplied cash 10,000 USD, existing demand 10,000, new demand 9,000, buffer 999, fee 1. Reserve 10,000 yields remaining 0; reserve 9,999 yields shortfall 1; HKD reserve yields unknown. JSON exported and checked; 390px inspected with no document overflow. No broker or model service was contacted.

Final command outcomes and the complete source hashes are recorded in the S146 knowledge-base evidence bundle. Reproduce with `npm test`, `npm run check`, `npm run build:web` and the listed suites. Declaration/hash checks do not replace the behavior evidence above.

## Remaining work

The local version guard is not a durable cash/share reservation ledger. A new review can still contain inaccurate or incomplete human declarations. Broker position/order/fill/assignment snapshots need stable identity, explicit coverage boundaries and reconciliation with local commitments before resources can be released or automatically merged without double counting. Full W03/W04, W05/W07 settlement/cash reconciliation, W08 two-leg lifecycle, and F70 account-wide risk remain unfinished. Real models, subscriptions and broker connections are still unconfigured; no live trading, secrets, git publication or device permission requests were used.
