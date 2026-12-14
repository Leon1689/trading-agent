# Wheel observation quantity conflicts

S169 · design v130 · 2026-12-11. W03/W04 remain IN_PROGRESS.

The frozen S168 implementation accepts a one-contract local order whose snapshot says two filled and one remaining, linking it to one existing obligation. The new guard marks that observation unresolved and rejects the link with WHEEL_ORDER_RESOURCES. The reproduction runs identical synthetic input against the frozen source and current source; raw observations are unchanged.

`wheel-order-resources.ts` owns exact six-decimal quantity checks before extracting resources or dropping terminal observations. Claimed filled/remaining amounts may not exceed original size. Options require whole contracts. Snapshot quantities must both be present and sum to original size for active orders. A Filled snapshot must exactly equal the original filled size with zero remaining. Cancelled/Canceled/Expired/Rejected snapshots require a known nonnegative filled quantity no greater than original and zero remaining; a cancelled unfilled remainder is not itself a contradiction. Invalid numeric text, negative quantities and fractional option fills remain unresolved. A quantity-free ordinary acknowledgement retains full original reservation; even a non-snapshot overfill is rejected.

Legal partial options still reserve filled plus working contracts once. Stocks preserve the existing fresh-base requirement and reserve the exact remaining shares. Termination continues to require refreshed human evidence; this is not proof of closed option positions, settled cash or authoritative resource release. No provider response or persisted order is silently repaired.

46 focused tests passed: domain resource rules, execution-budget application and Hono order-flow. Six new tests cover contradictory/fractional active options, incomplete/excessive terminal reports, valid cancelled remainders and partials, exact stock quantities, and actual CC/CSP review rejection against persisted conflicting observations without new submission or mutated candidate approval. Full 1674 tests passed with no failures or skips after build.

Browser: isolated synthetic PAPER configuration with a non-network stub gateway, one preseeded contradictory CC and one previewed candidate. Resource read displays unresolved/manual-review warning and no frozen approval card. Desktop and 390px screenshots inspected; document390/resource292. Before/after two full order records and ledger identical; logout private DOM cleared; owned server stopped. No actual broker/model/credential/device access.

All 114 acceptance texts, 29 traces, 70 BOBBY statuses remain unchanged:65 verified /49 incomplete. W03/W04/W07/W08/F70 still need the full external resource/event/reconciliation lifecycle. Check:complete remains1.
