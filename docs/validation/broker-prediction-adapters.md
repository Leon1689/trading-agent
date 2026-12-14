# Broker and prediction read validation

2026-12-06 · design v14 · S051. Local synthetic fixtures only.


## Typed broker and prediction read adapters (2026-12-06, S051)

The read-provider composition facade, IBKR read adapter, Kalshi/Polymarket adapter and prediction depth normalization now use strict TypeScript. The old providers.js and prediction-depth.js only re-export compatibility symbols. Four named adapter families use the independent fixed-host GET transport; no submission or approval port is available. The internal 14-operation compatibility enum is not a model tool registry; the model still receives 10 trading tasks.

IBKR checks the selected account allowlist before requests, rejects malformed or conflicting account identity in summary/cash/positions, and filters orders/executions by the selected account. Pagination, non-atomic coverage, missing source timestamps and partial endpoint failures retain their meaning. Prediction arrays/IDs/cursors/depth are validated; the requested event must match detail identity before fetching depth, and the selected token/condition must match the returned orderbook. Nonfinite/invalid/crossed depth is rejected. Unknown timestamp units remain unknown.

745 local tests,67 focused regressions,236 TypeScript files with zero whole-service injections, strict types/lint/format and170-module React build pass. Browser: real Pi session plus explicitly synthetic model and actual adapters with injected transport; event/result cards and DU1/TEST quantity10, value1000, raw cost99 render. A snapshot without complete valuation/cash semantics keeps aggregate amounts unknown. Exported prediction JSON contains Yes bid0.39/ask0.41; the current chat card does not yet render depth (remaining F28 work). Refresh only replays results; model calls remain2.390px layout has no overflow. No real model/market/broker calls or orders.

Remaining: runtime/composition/catalog/ledger host JS, full provider financial-field semantics, prediction depth presentation, all remaining BOBBY journeys and real external acceptance. Pi native tools/resources/compaction/entry points and interface-only Human in the loop remain.25 VERIFIED/56 IN_PROGRESS/33 TODO;89 incomplete. See validation/broker-prediction-adapters.md.

Four new boundary tests cover out-of-scope/mutation requests before transport, account-filtered results, conflicting/malformed account identity, prediction detail/selected-token identity, malformed serialized arrays/IDs/cursors and both sides of depth. Existing market/provider/service/personal/transport regressions pass. Browser evidence uses poisoned legacy execution paths. The exported bid/ask is checked separately from the still-missing UI ladder; neither is reported as a real market verification.
