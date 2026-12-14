# PAPER replacement validation

S170 · design v131 · 2026-12-11. F35 TODO → IN_PROGRESS only. 65 verified /49 incomplete.

74 focused /1684 full tests passed, 10 new tests, no failures/skips. Coverage includes final-fill subtraction after cancellation, independent one-shot submission, duplicate creation, exact contract/account/side/quantity protection with retained price-edit provenance, account selection, strict body rejection, target already filled, null/fractional/missing quantities, wrong broker identity, rollback of both records and business events, changed ancestor receipt, and source movement during async preview. Existing budget/Wheel/order tests still pass. A first run exposed two incorrect test expectations (READY state and account mismatch status); corrected to the actual contracts, without relaxing execution behavior.

Browser uses a dedicated synthetic runtime and stub gateway, not an actual broker/model: preseeded 2-share source; save total 3 at99.5001; human cancellation; refresh returns one final fill; create remaining2; independent preview and confirmation; one stub cancellation and one stub submission; authoritative UI reread does not repeat submission. No original ledger changes. Desktop and390px screenshots inspected, document width390/source326. Final confirmation retains original-fill basis; an initial UI omission was repaired, then rebuilt and full1684 rerun. Logout clears private DOM, owned server stopped.

In-place native amendments, exchange/funding tracking, real Paper, broker resource-release lifecycle and multilingual completion are not claimed. Read [contract and official references](../order-replacement.md). No actual Git staging, commit or push.
