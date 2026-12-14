# Prediction and portfolio view validation

2026-12-06 · design v15 · S052. Local synthetic fixtures only.


## Prediction depth and position view lifetime (2026-12-06, S052)

PredictionResearch is now an explicit chat feature component. It shows source/mode/time, raw event links restricted to the selected platform HTTPS hosts, all returned outcomes and selected-result bid/ask ladders with ten levels per page. It distinguishes explicit asks from binary-complement asks, USD/contract price from contract quantity, fees and missing timestamps. Stored depth is validated again before rendering: event identity, finite bounded prices, positive sizes, order, best quotes and spread consistency must agree. Unknown depth stays unavailable; it is never presented as executable trading liquidity.

PositionsFeature now keys its account view by account ID. PortfolioBrief only exists while read permission is enabled, and is keyed by the selected snapshot. Changing identity/snapshot or revoking permission unmounts the old result and aborts its browser request; even a transport that returns late cannot place a result into the new component. Re-enabling permission requires another explicit read. The browser cancellation does not undo an already authorized server snapshot write. Existing amount privacy remains persisted; hidden result text and DOM omit account/amount/cost details and disable export.

748 local tests,239-file TypeScript architecture/zero whole-service injections, strict types/lint/format and173-module React build pass. Render and boundary tests cover depth mismatch, malformed/nonfinite/crossed/unordered data, best/spread mismatch, unsafe or wrong-platform links, unknown values and escaped text. Real Pi session plus synthetic model and actual typed adapters: Yes bid0.39/ask0.41,12 levels with11–12 page, refresh preserves2 model calls;390px fits. Browser pauses a synthetic broker response, switches DU1→DU2 or revokes/re-enables permission, then releases it: no old card appears. Amount privacy persists after reload. No real model/market/broker calls or orders.

F25/F26/F27/F59 advance to IN_PROGRESS with concrete local UI evidence; full contextual prediction follow-ups, real providers, complete persisted position expansion and all remaining BOBBY journeys still need work.25 VERIFIED/60 IN_PROGRESS/29 TODO,89 incomplete. Pi native capabilities and10 trading tasks remain, as does UI-only Human in the loop. READ_ONLY default; IBKR PAPER needs per-action human confirmation; LIVE unauthorized. See validation/prediction-position-views.md.
