# Ledger source-origin and projection diagnostics

S166 · design 2026-12-11.v127 · 2026-12-11. 95 focused / 1655 full tests passed (7 new, 0 skipped), production web build, strict types, architecture, runtime and lint passed. Full suite used concurrency 4 after build. Synthetic browser saved one personal ledger correction, verified request/source/projection IDs, reopened revision 2, inspected desktop/mobile screenshots, checked no horizontal overflow and logout cleanup. No broker/model/device access and no orders.

| Owner | Contract / behavior |
| --- | --- |
| API standalone composition / optional legacy trading runtime | Bind a callback to the owning store; no service locator or new route authority. |
| Infrastructure ledger origin reader | Snapshot active operation and request contexts. Child partial IDs never borrow unrelated parent IDs. Account context describes session selection only. |
| Ledger SQLite repository | Strict optional origin from host callback, within the current/history/outbox transaction; immutable historical bodies and financial digests unchanged. Unknown or absent context stays absent. |
| Ledger projector | Validate persisted origin; destination taskId and trace from original source, source event remains correlation/causation ID. Destination event and projection marker commit together. Account metadata additionally requires broker read scope. |
| Application/domain | Existing personal ledger calculations, preview digests, explicit human save and revisions remain authoritative; model compatibility only creates proposals. |

[Data flow](../ledger-origin-diagnostics.mmd). The source ledger and business event database are separate transactions. Source commit is not undone when projection fails; retry projects missing revisions once using original IDs. Corrupt origins stop projection without moving the cursor. This does not add authorization, claim broker account ownership, or fabricate diagnostics on old records or independently constructed ledger libraries.

Evidence: `packages/trading/test/ledger-origin.test.js` (6 tests), new Hono correction test, existing repository/outbox/correction/delivery/compatibility/request-scope regressions. Full suite includes standalone runtime resource cleanup, packaging and native boundaries. The unchanged UI was exercised with one synthetic 0.01 USD correction; P/Q unchanged, revision 1→2, no orders. A wrong expected browser button label caused one observation timeout; the actual button was then located and clicked once.

A07 remains IN_PROGRESS until a final graph/ownership/contract review covers the full requirement. Real external services remain separately unverified. Overall matrix remains 64 VERIFIED /45 IN_PROGRESS /3 IMPLEMENTED /2 TODO.
