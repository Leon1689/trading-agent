# PAPER cancel-and-replace

S170 · 2026-12-11 · design v131. F35 remains incomplete.

This is a coordinated cancel-and-new-order workflow, not an in-place broker amendment. A human saves a versioned plan on an active acknowledged/partial order, fixing identity and execution terms. `targetTotalQuantity` includes already filled quantity on that source order; `limitPrice` is the intended replacement limit. Saving has no broker side effect. A changed active plan replaces its old plan ID, before cancellation only.

The original cancellation uses its existing separate Human in the loop approval. A complete final Cancelled/Canceled snapshot must match broker ID, state known nonnegative whole fills no greater than original size, and explicitly zero remaining. Missing order, cancellation request acknowledgement, fractional/unknown quantities, Filled and Expired do not qualify. The new unsubmitted quantity is target total minus final fills; a nonpositive result blocks creation and never creates a reverse order.

A SQLite transaction creates a normal draft, attaches host-only provenance, and links the source plan. All order business events roll back with storage failure. Current-version retries return the same draft; stale revisions reject. Provenance binds source ID/revision/client ID/broker ID/field hash/receipt hash/plan ID/target total/final fills. Draft edits preserve this metadata and may change price, but cannot change identity, execution terms or computed quantity. Preview before/after I/O, review, and reservation revalidate the entire source chain (bounded to 100, cycles rejected). Source changes invalidate the old draft, with no silent resize or automatic resubmission. A later replan after draft creation is not implemented; discard an invalid draft and explicitly review a new intent.

New submission and any warning reply retain separate human confirmation, current PAPER session/position checks, budgets, Wheel evidence and account resource comparison. Cancellation does not automatically release existing commitments or prove settled cash/closed option obligations. No model tool, native amendment capability, FX or funding-transfer capability is added. No real broker was contacted.

Human HTTP routes (authenticated/CSRF, selected-account binding):

| Route | Input | Result |
|---|---|---|
| POST /api/human/orders/:id/replacement/plan | revision, targetTotalQuantity, limitPrice | Current source order with plan |
| POST /api/human/orders/:id/replacement/draft | revision | New or already-linked unsubmitted draft |

Boundary schemas live in contracts/orders.ts; pure cancellation quantity and identity checks in domain/order-replacement.ts; workflow in application/order-replacement.ts; human port in OrderApplication and Hono composition; SQLite order repository persists both records/events; React OrderReplacement displays source basis even in a frozen confirmation card while disabling plan controls. New source events retain current request diagnostics through the existing repository.

Official references read on 2026-12-11: [modify order](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/orders/modify-order), [order status](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/order-monitoring/order-status), [live orders](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/order-monitoring/live-orders). Native modify uses a direct body and can return a new warning; it is not interchangeable with local draft edits. Documented snapshot fields do not establish a reliable structured current limit price for uncertain native-amend recovery. These docs informed the choice of explicit cancellation and independent submission; they are not evidence of a real broker session.
