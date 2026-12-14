# Typed compatibility composition validation

2026-12-06 · design v52 · S089. Local isolated tests only.

Legacy-client capability assembly moved out of TradingService into a strict TS infrastructure composition module. `service.js` is reduced from 616 to 466 lines. The module selects explicit interfaces derived from existing application/adapter types, not the whole TradingService or a generic locator. The existing 13-group / 122-operation boundary, catalog validation, identity, scopes, closing and audit remain unchanged.

Order draft/read capabilities, human order capabilities and the two contract lookup methods are distinct inputs. Symbol strings, query fields, cancellation and execution-enabled checks are preserved. No arbitrary broker method or new model tool was added. Historical catalog metadata does not become the model registry: the primary model, Hono and native task paths still use the ten-task registry and never call the compatibility dispatcher.

Legacy monitor inputs now have a zod transport-shape boundary before the typed OrderMonitor. Revision, enabled flag and optional interval retain their values; the existing service still owns interval/state/lease rules. Calls to zero-argument methods omit arguments that were already ignored. No operation, native capability or stored history is removed, and no database migration is introduced.

Validation:

- Focused compatibility, catalog, service, reconciliation-monitor and monitor-boundary suites: 64 passing tests.
- `npm test`: 991 passing tests, including isolated compiled-package behavior.
- Types, architecture, lint and format: passed; 362 TS files, zero direct whole-service injections and no new dependency exception.
- `npm run build:web`: passed, 210 modules.
- The design audit remains valid; complete mode remains exit 1 with 80 incomplete requirements.

Three new regressions verify unchanged contract read input/signal and READ_ONLY guard; monitor value/status mapping plus model rejection; and dynamic closing/human-only guards before callbacks. Existing tests retain all 122 mappings and human-only rejections, data validation, audit behavior, monitoring/reconciliation and primary API paths. The initial added contract test supplied a numeric strike where the legacy catalog requires a decimal string; the fixture was corrected to the existing contract without loosening validation.

A new isolated Hono/React process deliberately throws if the primary flow calls old execute/compatibility.execute. With the original SDK and offline synthetic model output, the UI completed official write/edit/read/bash and assess_position. Fourteen tools were disclosed and the specified valuation returned 10.450584. Desktop and 390px screenshots were inspected. Refresh and explicit reauthorization read saved results without additional provider calls (six total). The fixture has one chat, one COMPLETED job and no orders. Auth URLs and fixture credential configuration are not published.

These tests do not establish real model, market or broker integration. All 114 acceptance conditions, 29 user-request traces, 70 BOBBY requirements and 122 compatibility operations remain. The matrix is 34 VERIFIED / 60 IN_PROGRESS / 20 TODO. Remaining TradingService/standalone runtime JS and complete personal journeys still need implementation. Default READ_ONLY, independent native grants, configured IBKR PAPER with DU allowlist and per-action human UI approval, and unauthorized LIVE remain unchanged.
