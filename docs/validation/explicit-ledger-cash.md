# Explicit ledger cash and W01 acceptance

S159 · 2026-12-11 · design v120. W01 is VERIFIED against its unchanged original acceptance.

A concrete input defect was fixed: tradeOf previously defaulted missing/null buyback and option fees to zero; previewAssignment also defaulted missing stock fees. All new direct writes, proposals, imports and assignments now require explicit exact cash amounts. A known zero must be supplied; blank/null/nonfinite values refuse. Failed imports roll back every row/state/history/outbox. Existing stored integer-cent zeros and original legacy bytes remain readable; no source facts are retroactively invented. Two preserved legacy UIs start these fields blank and explain total USD and separate stock/option fees. The default Hono/React three-view application is unchanged.

| Original W01 clause | Implementation and observed evidence |
| --- | --- |
| C=(N-P)/Q only when Q>0 | options-ledger.summarize and wheel-analysis; ledger/quant tests retain negative cost, preserve P at Q0 and avoid division by zero. |
| P=opening+confirmed sell receipts-buyback-actual option fees | Single integer-cent aggregation; direct ledger, proposals and corrections tests prove drafts/future premium do not enter P and fees change it exactly once. Newly missing amounts refuse instead of supplying zero. |
| Per-share/per-contract/total units converted once | Inputs explicitly total USD, stored integer cents, exact v2 import/export. Browser2contracts with123.45/20.10/1.35 totals yields P602, not a multiplied premium. |
| Stock fees and option fees separate in N/P | CC/CSP assignment and reviewed-delivery tests leave P unchanged by stock fees; CC loss-floor and CSP stock-cost rules use fees exactly once. |
| Separate broker tax cost, cash, liquidation value, P/L, accounts and symbols | Human current-revision ledger bindings plus task reader and Wheel brief; unbound/duplicate/stale/wrong-account cost omitted, separate symbols/currencies retained. Hono restart/rebinding tests show personal C51.99/51.995 separately from broker55. |

116 targeted tests and1600 full tests passed; five new behavior tests cover missing direct/proposed/import cash with complete rollback, missing delivery fee and explicit zero, real authenticated legacy HTTP, and a blank human form saving total cash once. Five prior fixture sites now explicitly supply their previously assumed zeros; one overflow counterexample also supplies stockFees0 so it reaches its intended check. Initial DOM test used the wrong button wording and was corrected to the observed label. No assertion or production guard was weakened.

Initial full npm test stalled in existing compatibility-host.test.js; only that child was terminated, and the failure log is preserved. A bounded isolated9-test diagnostic passed. Final npm test -- --test-concurrency=4 passed all1600. The production compatibility module was not changed, and the stall's root cause is not claimed fixed.

Synthetic browser: preserved legacy standalone ledger UI, no external model/broker. Cash fields blank, missing amount rejected at revision1. Explicit123.45 income/20.10 buyback/1.35 fee/2contracts savesrevision2, P602,C51.99,N11000,Q200. Stock delivery fees also start blank; no delivery or order submitted. Server stopped. Desktop and390px screenshots inspected; document390 with no page overflow, but old wide tables wrap narrow cells. This is not complete U06 accessibility/mobile acceptance, nor a mounted Harness browser test. Modern Hono cost/delivery pathways covered by targeted/full regression.

W01's personal-cost semantics are verified; complete real broker source identities/events, ledger reconciliation and external connection verification remain W07/G05. W03/W04 still need full obligation/cash and durable resource reconciliation; W08 independent leg lifecycle remains incomplete. All114 acceptance texts,29 user traces and70BOBBY retained:64verified/50incomplete. No real credentials, staging, commit or push.


Additional opening-cash finding: positionOf also defaulted missing opening net to zero, and legacy import discarded even a supplied signed value by hardcoding zero. New writes now require an explicit amount; legacy import preserves the supplied openingNetPremium and refuses its absence. Stored original records remain unchanged. The fifth new test covers direct/proposal/import rejection, signed values, idempotency and conflict. Related synthetic position/import/package fixtures explicitly state their known zero.

Extended browser restarted the same isolated ledger: blank opening rejected, ALT explicit0 savedrevision3, legacy OLD opening-20.15 savedrevision4 with C55.10075; prior TEST P602/C51.99 retained, no orders, server stopped. An offscreen/intercepted import summary was bypassed only after observing its file input already visible; input selected once and waited for revision4.

First extended1600 run had3 failures: one package fixture still omitted opening0 (fixed); existing native grep/MCP cases timed out after approximately2425seconds. Cause not established. Their permissions, timeouts and assertions were unchanged.24 native/package tests then passed, followed by final1600 full tests at4-concurrency;116 targeted tests passed. All intermediate failure and1599-pass logs are preserved.
