# Standalone runtime resource ownership validation

2026-12-06 · design v53 · S090. Local isolated evidence.

The standalone runtime now acquires resources through `packages/application/src/runtime-resources.ts`. Each successful factory return transfers ownership. Initial ledger-event projection must succeed before the runtime is exposed. Startup failure releases acquired resources in reverse order; successful cleanup preserves the original error, while dual failure retains both errors and the original cause.

`close()` shares one Promise and drains service, runner and ledger in order. Every acquired resource is attempted even after a cleanup error; all failures are retained. The owner has only typed factory/resource ports. A factory remains responsible for resources allocated before it returns: partially failed TradingService construction is not claimed covered. Configuration/path preparation and remaining business composition still need migration.

Ten new regressions cover five acquisition/flush failure points, concurrent close, all cleanup failures, dual startup/cleanup failure, and actual standalone projection/close integration. 1001 full tests and 20 resource/native-launcher tests pass, along with types, lint, formatting, 363 scoped TS files/zero direct whole-service injections and the 210-module Vite build.

The isolated browser used synthetic model events with the official SDK and temporary SQLite, with old dispatch paths disabled. Official write/edit/read/bash and assess_position succeeded; 14 tools, six provider calls, one completed chat job and no orders. Desktop and 390px screenshots were inspected. Explicit reauthorization after reload read the saved result without more provider calls. No real model, market or broker was contacted.

All 114 acceptance conditions, 29 trace rows, 70 BOBBY entries and 122 compatibility operations remain. 34 VERIFIED / 60 IN_PROGRESS / 20 TODO means 80 incomplete. Native capability, independent permissions and human-only PAPER execution boundaries remain; this checkpoint does not complete E01 or authorize LIVE.
