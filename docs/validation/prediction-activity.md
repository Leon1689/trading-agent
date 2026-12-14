# Prediction activity and source semantics

2026-12-06 · design v67 · S104.

The existing research_prediction result now contains per-platform activity boards. Five strict TS modules separate the contract, pure ranking, application projection, provider normalization and React view. No model tool, primary navigation item or execution port is added. The legacy predict.board volume/movers path uses the same projection.

Ranking covers the returned page only. Volume descends; movement descends by absolute value while preserving its sign. IDs break ties deterministically. Zero participates; missing values, duplicate IDs and mismatched identities do not become zero or silently join another platform. The view reports sample and exclusion counts, outcomes, source metadata and liquidity limitations. Switching views does not fetch or mutate the result.

For a source-confirmed Kalshi binary contract with a 1 USD notional, current and prior-day YES trade prices produce (last - previous) * 100 percentage points, labeled estimated. Thus 0.40 to 0.45 is +5 pp, while 0.40 to 0.20 is -20 pp. Contract volume and best YES bid/ask quantities retain their units. Quote quantities do not imply aggregate or executable liquidity. Unknown notional, market type or prior price prevents conversion.

Reviewed Polymarket definitions list oneDayPriceChange, volume24hr and liquidityNum/liquidity without establishing outcome association, denomination or exact interval endpoints. Raw values remain in the result. The UI labels unspecified units and excludes unverified price changes from the pp board. No USD conversion or interval endpoints are fabricated. The 24-hour interval is source-reported, with unknown endpoints.

Kalshi explicitly documents updated_time as non-trading metadata time. The reviewed Polymarket updatedAt definition does not establish a quote timestamp either. Both market adapters now retain metadataUpdatedAt separately and report quote asOf as unknown. This prevents metadata edits from making stale prices appear fresh; the separate timestamped orderbook path is retained. Existing stored history is not rewritten.

1089 full tests, 63 focused tests, strict types/lint/format, 408 scoped TS files with no direct whole-service injections and the 219-module build pass. Five new domain/provider/task cases plus one React rendering case cover units/signs/zeros, unknowns, malformed numbers, identity/exclusions, GET-only calls, scope rejection and invalid historical boards. Existing native CLI/RPC/MCP and package tests pass.

A synthetic-provider Hono/React browser run shows GAIN/LOSS/ZERO volume order and LOSS/GAIN/ZERO movement order with -20/+5/0 pp. Switching keeps the provider-call count at one; the 390px page has no horizontal overflow. Polymarket displays unspecified volume/liquidity units and an explicit empty movement view. No live source, model, account, order or approval is used.

F64 advances from TODO to IN_PROGRESS. Polymarket outcome/units, precise source window endpoints and real-source validation remain open. The matrix is 37 VERIFIED, 60 IN_PROGRESS, 17 TODO: 77 incomplete. Original 114 acceptances, 29 trace entries, 70 BOBBY items, 122 compatibility operations and ten task tools remain. Native capabilities and independent permissions remain; PAPER requires individual human UI confirmation and LIVE is unauthorized.

Primary documentation reviewed: [Kalshi OpenAPI 3.39.0](https://docs.kalshi.com/openapi.yaml) and [Polymarket market response fields](https://docs.polymarket.com/api-reference/markets/list-markets). Documentation review is separate from the synthetic runtime tests.
