# W05: clause-by-clause acceptance

S153 · 2026-12-10 · design v114. Acceptance text unchanged. Runtime code is byte-for-byte identical to S152 and the S150 delivery implementation. This is an evidence/status audit, not a new execution capability.

| Original clause | Implementation and executed evidence |
|---|---|
| Confirmed CC, remaining Q: R=qK, L=max(A−R,0), N'=N−A+L+F, Q'=Q−q, P unchanged | domain/options-ledger.ts previewAssignment; reviewedDelivery; delivery.test.js partial CC persisted/reopened N5600, Q100, P500, C51 |
| Fee outside max; C=51 | delivery.test.js: fee50 gives N5650/C51.5; profitable sale does not transfer profit; no-fee sample C51 |
| Full clearance follows W06 | same test: Q0/N0/Cnull with P500 retained, cash proceeds less stock fee |
| CSP Q'=Q+q, N'=N+qK+F, equal cash debit, P not added again | delivery.test.js: N increase4050, stock cash−4050 including50 fee, Q200→300 and P unchanged; persisted C48.5 |
| Unconfirmed delivery cannot cover CC | preview leaves ledger unchanged; actualDeliveryConfirmed=false rejected at contract/HTTP and ledger save; source position remains Q200; trading coverage still requires independently verified broker stock rather than expected CSP receipt |
| Human/UI and persistence | real Hono tests reject missing session/CSRF/Origin/scopes, wrong account, false actual confirmation, stale digest and binding ABA; atomic rollback and complete runtime restart/outbox scope/idempotence pass |

Executed current targeted command: node --test packages/ledger/test/delivery.test.js apps/api/test/ledger-delivery.test.js apps/web/test/ledger-delivery.test.js: 11 pass, zero fail/skip. S152 recovery full1563/check/build executed 2026-12-10 against identical runtime source; S153 final checks recorded in the immutable evidence archive. The unchanged UI already has S150 actual browser evidence (CC51/CSP39.05, frozen preview, double human review, restart, 390px), plus current SSR regression. No fresh browser run is claimed for this status-only audit.

W05 status is VERIFIED. W07 remains IN_PROGRESS: actual broker identities, fixed stock/order/fill/cash/ledger reconciliation and conflict adjudication are separate original acceptance clauses. S150's shared unfinished note had combined these with W05. Its history is retained; this audit corrects that grouping without shortening any original requirement. This workflow handles all contracts of one reviewed trade, which may deliver only part of the stock holding. Allocation within a multi-contract trade still requires prior reconciliation/splitting; adjusted or non-stock deliverables are not supported here. Calculated stock cash is persisted delivery evidence, not a broker balance mutation or proof of external reconciliation. No actual credential/model/provider/device/order or actual repository staging/commit/push.
