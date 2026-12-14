# Typed HTTP host lifecycle validation

2026-12-06 · design v51 · S088. Local isolated tests only.

The 151-line JS HTTP host is now a 49-line compatibility adapter. Strict TS owns bootstrap (127 lines), serial maintenance, listen/settings validation and static-asset loading. The bridge only constructs the existing runtime, resolves its build path and selects explicit ports. No architecture exception, `any`, broad assertion or `allowJs` was added.

Listen and selected deployment settings are validated with zod. A supplied zero session TTL is now rejected instead of silently falling through the old truthiness check; the original authentication range remains 1–86400000 ms. Loopback-only binding, launch-token generation, browser sessions, Origin/CSRF, no-store/CSP and existing routes remain intact. Loaded asset bytes stay stable across later builds; loading is not claimed to be atomic against an external concurrent build.

Maintenance receives only a background-read callback, optional ledger projection and an audit sink. Ticks never overlap: the next delay begins after completion. Stop clears timers and drains pending work; stopping between timer delivery and actual work prevents a new call. An audit-sink failure stops the loop and is surfaced by drain, without an unhandled rejection. This does not implement complete operational alert delivery.

Concurrent close callers share one promise. Shutdown aborts request signals, drains the listener and maintenance, then releases the owned host once. Startup validation, missing resources and listen failures clean up the acquired host. Cleanup failures are collected and reported; a synchronous error from the explicit idle-connection cleanup cannot skip host release. Reporting an underlying I/O failure does not claim that every OS cleanup succeeded or that persisted actions were rolled back.

Validation:

- `node --test --test-timeout=30000 apps/api/test/*.test.js`: 73 passing API tests.
- `npm test`: 988 passing tests, including isolated compiled-package checks.
- Types, architecture, lint and formatting: passed; 360 TS files and zero direct whole-service injections.
- `npm run build:web`: passed, 210 modules.
- `check:design` checks valid evidence; `check:complete` remains exit 1 with 80 incomplete requirements.

Fourteen new regressions cover serialized timers, idempotent drain, stop-before-start, abort, distinct projection/tick errors, audit failure, disabled polling, loopback/authentication, concurrent close, occupied ports, missing frontend files, invalid settings and shutdown failures. The initial cleanup-fault test also intercepted Node's internal close path, leaving a fixture listener open. The fixture was corrected to target explicit post-close cleanup; its failed log is retained and the final full suite passes.

The isolated browser used the original SDK with synthetic offline model output and a new database. A cancelled first turn ran no tools; an explicit later question executed official write/edit/read/bash and assess_position. Fourteen tools were disclosed, the specified Black–Scholes case produced 10.450584, desktop/390px screenshots were inspected and refresh reauthorization only reread results (seven provider calls total). One chat/two jobs, CANCELLED/COMPLETED, no orders. The final exceptional-cleanup change after browser startup was separately verified in the final shutdown regression. Private auth files and synthetic credential configuration are not publication artifacts.

No real model, market or broker was contacted. Default READ_ONLY, independent permissions, configured PAPER DU allowlist with per-action UI approval and unauthorized LIVE remain unchanged. Original Pi capabilities, all ten trading tasks, 122 historical operations, 70 BOBBY requirements and 114 acceptance conditions remain. The matrix is 34 VERIFIED / 60 IN_PROGRESS / 20 TODO. Remaining JS application/runtime composition and incomplete personal journeys still require implementation and external integrations still require separate verification.
