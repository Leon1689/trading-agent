# Typed market adapter validation

2026-12-06 · design v13 · S050. Local fixtures only.

741 full tests,46 provider/service/transport tests, strict types,229-file architecture/zero whole-service injections, lint/format and170-module React build pass. Both shipped provider configuration examples parse successfully.

Four new boundary tests cover unknown authority/configuration fields, invalid limits/feed/account scope, unsafe fixture JSON, later configuration mutation and isolated fixture result clones; malformed quote/currency fields; whitespace/null unknown values; malformed nested option quote/Greeks/cursor and preserved unknown Greek units/multiplier. Existing market/news/history/options/broker/prediction regressions remain in the complete suite.

Browser: real Pi session and actual research_market/FMP typed adapter, synthetic model/fetch only. A valid123.45USD quote appears with explicit fixture provenance. A second query's malformed price object produces UPSTREAM_SCHEMA for TEST.quote while other sections survive; no fabricated quote or fixture-secret appears.390px document width is390; model count2. Legacy execute and CompatibilityBoundary.execute are poisoned, so the primary path is independent.

Limits: IBKR/prediction-specific normalizers and provider facade remain JS; full schema coverage of all financial/provider-specific fields and real external entitlements are not proven. Unknown configuration keys now explicitly fail INVALID_CONFIG. No orders, external credentials or calls were used. Pi native capabilities,10 tasks and interface Human in the loop remain.25 VERIFIED/56 IN_PROGRESS/33 TODO,89 unfinished; complete gate1.
