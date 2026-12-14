# Portfolio exposure and explicit FX

S175 · design v136 · 2026-12-11. F12 remains IN_PROGRESS.

The existing research_market calculation accepts portfolioExposure, requiring compute and portfolio independently. This is an explicitly supplied scenario, never a read of the currently selected account. No provider, broker, model, draft or ledger port is added; ten tasks and native Pi capabilities remain unchanged.

The input names baseCurrency, valuationAt, maxAgeSeconds, maxGrossWeight and inputSource, plus up to100 positions and50 directed FX quotes. Each position has an accountRef/positionRef unique pair, instrumentId, display symbol, asset class, currency, nullable signedMarketValue/valuedAt, and nullable mapping/composition. Fields and thresholds have no defaults. References are input declarations, not authenticated broker identity. Both input and output retain the INPUT_DECLARED_UNVERIFIED boundary.

Stock mapping names a stable underlying ID, label, source and asOf. Equal IDs combine; equal tickers alone do not. Conflicting mappings for the same instrument ID exclude its underlying attribution. ETF composition declares LONG_ONLY_EQUITY_NAV_WEIGHTS with source/asOf and up to100 unique positive component weights summing to at most1. Below1 leaves an explicit residual. Only one level of unlevered equity NAV weights is supported; no recursive fund lookup. OPTION/OTHER stay unmapped; premium market value is not underlying delta risk.

FX means1 from = rate to, where to equals baseCurrency. Duplicate directions, self-pairs, zero rates and ambiguous target currency reject; no inversion or triangulation. Valuation, mapping and FX times must precede the explicit reference and fit the explicit maximum age. The application rejects a future reference relative to its injected current clock. Old scenarios may be evaluated as old scenarios without being called fresh observations.

## Arithmetic and report

The pure domain uses BigInt: input money8 decimals × FX12 decimals × component weight8 decimals, preserving exact products through28 decimals. Same-currency values need no invented rate. Signed/net contributions and absolute/gross contributions are separate. Gross concentration excludes cash and never nets long against short. Unknown conversion is not zero. Known convertible but unmapped value is a separate residual; missing FX/value rows have unknown amounts and do not enter this residual.

Only complete supplied coverage and a positive denominator permit grossWeight and aboveLimit. The exact gross amount is compared to the explicit threshold; displayed ratio is approximate. Zero denominator remains unknown. Complete means computationally complete within the supplied rows, not a verified complete real portfolio.

contracts/portfolio-exposure.ts validates strict inputs and report conservation, identities, directed conversion, allocation weights, usable source times, duplicate flags and completeness. domain/portfolio-exposure.ts owns deterministic aggregation; application/portfolio-exposure.ts owns boundary validation and reference-time checks. Existing task diagnostics and fixed errors apply.

## UI and lifecycle

PositionsFeature exposes PortfolioExposureWorkbench with an empty JSON material field and explicit format/units. It requires a separate private-material/compute checkbox. PortfolioExposureReport is shared with chat task results, shows20 groups per page, source contributions, original/converted amounts, FX direction/time and missing reasons. All source text is escaped. Input changes and permission withdrawal clear results; hiding amounts, changing selected account/snapshot, closing or logout unmounts the workbench and aborts pending work. Restoring a hidden workbench restores neither material nor permission. No scenario silently fills an order or existing rebalance plan.

Trusted automatic identities/ETF composition, option Delta and other risk measures, actual broker-linked reconciliation and complete rebalance execution remain separate unfinished F12 work.
