# Typed trading host validation

2026-12-06 · design v55 · S092. Local isolated evidence.

The remaining TradingService host logic now lives in strict TypeScript `trading-host.ts`: explicit service fields/assignments, capabilities/bootstrap, background wiring, model grants, legacy entry and close. The original constructor remains available through a 17-line JS bridge (previously 362 lines) supplying named configuration/order/simulation/task/error factories. These factories are not passed into business use cases. No any, broad casts, allowJs or architecture exceptions were added.

NativeTurnScopeSchema rejects invalid grants before lazy task assembly. Previously issued tools recheck host closure before work; legacy provider names are validated against the closed read-only operation set. A dynamically disconnected ledger fails explicitly instead of using a stale capture; a database path or caller-owned store is required. Existing store ownership/close behavior remains. Legacy task/order wrappers and configuration I/O are still migration boundaries, so this does not complete E01. Host model-tool arrays remain unknown at the injected factory boundary; the registry and native preflight own concrete validation pending a tighter shared factory contract.

Four new behavior tests cover invalid grants/lazy initialization, issued tools after close, disconnected ledger and missing database location. 1011 full tests, 58 focused tests, strict type/lint/format checks, 368 scoped TS files/zero direct whole-service injections and the 210-module Vite build pass. Existing startup cleanup/data retention and isolated compiled-package tests also pass.

The isolated official-SDK browser flow kept old dispatch disabled and completed write/edit/read/bash plus assess_position: 14 tools, six synthetic provider calls, one completed job, no orders. Desktop/390px screenshots were inspected; reload with explicit grants read saved results without a new call. No actual model, market or broker was contacted. All 114 acceptance conditions remain; 34 VERIFIED and 80 incomplete. Native permissions and human-only PAPER confirmation stay unchanged; LIVE is unauthorized.
