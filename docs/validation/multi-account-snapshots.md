# Multi-account fixed snapshots and revoked account access

2026-12-07 · S113 · design v75. Local synthetic verification only; no real broker/model credentials or browser permission were used.

## Covered behavior

The existing prepare_portfolio_brief task now checks source/time/environment compatibility in a pure domain module before presenting currency totals. Multiple providers are represented by explicitly labelled synthetic sources in tests, not by new working brokerage connectors. Equivalent timezone offsets compare as the same instant. Data transport mode does not imply order execution environment. Duplicate selections count once; duplicate account/snapshot identities, contracts or cash cannot inflate totals. Mixed, unknown or incomplete data retains detail but produces no comparable sum. Exact decimal arithmetic and currency separation remain.

The React holdings feature offers fixed snapshot selection and explicit private analysis consent; selection changes unmount the prior request and clear consent. The request uses the same portfolio task, broker+portfolio scopes, fixed snapshot IDs and includeNews:false. No capture fallback, model tool, approval or broker command was added. Render tests cover the initial consent/empty state, visible provenance and hidden amounts. These tests do not replace real browser interaction.

Saved snapshot get/list now checks the current account whitelist. Revocation hides metadata and rejects details, including model-context reads, while retaining the original record. Restoring the whitelist permits reading again; no provider call or evidence deletion is needed.

## Verification

- 47 focused domain/task/account/input/component-render tests passed, including 10 new tests across the affected suites.
- 8 legacy UI DOM tests passed after giving the reconciliation fixture its explicit DU1 read-only whitelist. The initial full suite exposed this formerly implicit authorization; production access checks were retained.
- Final full suite: 1180 passed; strict type, architecture, lint, formatting and build checks passed. Architecture scans 431 TS files, whole-service injection count 0; Vite builds 232 modules.
- All 114 requirement IDs/acceptance text and 29 original-request trace rows remain. F57/F58 move TODO→IN_PROGRESS; 38 VERIFIED /63 IN_PROGRESS /13 TODO. Strict complete returns 1, not success.

## Remaining work

Real multi-broker adapters, verified FX and daily-change attribution, full multi-account approval invalidation and actual browser interaction remain unverified. Source environment may be UNKNOWN; it is never guessed from account prefixes. Cash plus positions is explicitly not broker net liquidation value. Historical metadata listing is bounded by the existing paginated repository; this phase does not claim all-history pagination was redesigned. The S111 voice/PWA candidate remains separate and uninstalled. Native Pi capabilities and human-only IBKR PAPER execution are preserved.
