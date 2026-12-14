# Wheel roll leg tracking

S173 · design v134 · 2026-12-11. W08 remains IN_PROGRESS.

A human may link two existing IBKR PAPER CALL orders in the same allowlisted DU account: BUY/CLOSE old contract and SELL/OPEN new contract, matching underlying, intended quantity and confirmed multiplier with different conids. This is a local observation group; it has no broker, approval, draft creation or ledger-write capability. The existing ten task tools and all Pi native capabilities are unchanged.

## Contract and ownership

- contracts/wheel-roll.ts owns strict create/read/recheck inputs and public views. Fees are required nonnegative integer USD-cent strings, not defaults; unknown keys reject.
- domain/wheel-roll.ts owns pair identity, exact limit-price scenario calculation, quantity evidence and independent progress. Snapshot=true, matching broker ID, known status and whole bounded quantities are mandatory. Active quantities sum to original quantity; terminal observations require zero remaining, and Filled requires full quantity. Cancellation requests and UNKNOWN never become final merely because an earlier receipt exists.
- application/WheelRollService owns human access, immutable linkage, review revisions, separate leg observation events and source-change detection. One order can belong to one group; repeated creates return the group without duplicating events. At most 500 groups per account; reads refuse overflow rather than silently omit groups.
- infrastructure/wheel-roll-adapter.ts validates persisted inputs, hashes canonical schema projections, uses fixed SQL and puts group plus both leg audits in one SQLite transaction. HTTP request context is inherited by the existing store audit boundary. Group ID derives from both order IDs; saved observation hash and account identities are revalidated on read.
- Hono GET/POST /api/human/wheel-rolls and POST /api/human/wheel-rolls/:id/recheck require authenticated browser session; mutations require CSRF. The browser's current account selection and cancellation signal apply. The React inbox form has no fee defaults and clears on account change/logout.

## Reading and rechecking

Create names accountId, closeOrderId/closeRevision, openOrderId/openRevision, and separate closeEstimatedFeesCents/openEstimatedFeesCents. Read uses accountId. Recheck names accountId, group revision and the exact current observationHash shown by the prior read. A changed order/ledger/mapping causes conflict; a new read is needed. Price edits may be reviewed; account/contract/quantity changes cannot silently repurpose the original association.

A recheck acknowledges currently shown evidence, including incomplete or partial execution. It does not certify source freshness, approve a trade, release resources, mark cost reconciled, or replace each order's existing preview/Wheel/coverage/human-confirmation requirements. Existing order-card data has its own displayed version; refreshing the group does not refresh the broker or every order card. Use the inbox authority refresh and per-order read controls for those observations.

## Money and limits

Forecast assumes both original intended quantities fill at their current limits. BigInt preserves exact cents; any sub-cent total stays unknown. Forecast subtracts explicit estimated fees only. A cancelled/part-filled pair may still display this explicitly hypothetical full-plan scenario; it is not remaining executable quantity or actual PnL. Actual fees and net cash remain null until reliable execution/fee reconciliation exists. No fill, assignment or cash event is automatically posted and coverage never releases merely from grouping.

This does not implement an atomic combo order or automatic roll. Full W08 acceptance still needs linked actual cash/fee events and lifecycle reconciliation. Local synthetic validation is not external IBKR acceptance.
