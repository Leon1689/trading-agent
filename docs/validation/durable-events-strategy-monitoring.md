# Durable events, parameterized rules and monitoring validation

Date: 2026-12-06. Scope: design v5 increment after the 600-test task/Hono/React checkpoint. Independent temporary data only. No real external model API, market account or IBKR PAPER session was configured; no broker order was sent. Real Pi SDK sessions use a synthetic streaming provider for local browser checks.

## Executed behavioral checks

- Full integrated suite passed 687/687 tests with no skips or failures, including the structured-rule card and partial-delivery-fee regressions. Strict types, the 157-file scoped architecture guard, lint, format and the production React build passed. The installed checkpoint is rechecked using the same complete suite before delivery. Tests cover the actual Hono composition with legacy dispatch forced to fail, not just mock controller returns.
- Persistent events: SQLite rollback on append failure; scope filtering before paging; order facts and consumed approval visible before transport; warning deduplication; ledger-source identity, revision continuity and idempotent cross-database replay.
- Conversations: request conflicts, one model call on retry, ordered cursors, tool-name inventory, scope/session revocation, explicit terminal-history reauthorization, expired lease recovery, shutdown and late-worker fencing. Actual Pi registrations are 10 by default, 14 with all four basic grants, and 17 in the native extension/MCP/codemode fixture.
- Strategies: all 13 templates compile only accepted parameters; technical and point-in-time event predicates; duplicate/conflicting events; requested dates, budget, fees and benchmark policy; exact next-session 09:30, DST and half-days; intrabar uncertainty, borrowing/margin, drawdown and explicit human resume; no lookahead; immutable version/data hashes.
- Monitoring: ten simultaneous monitors allowed, eleventh and over-quota resume refused; persistent leases, expired recovery, stale historical data, backoff and cancellation fences; PAPER_DRAFT_ONLY requires the independent DU grant, emits an incomplete draft and never confirms it. Archive keeps versions, backtests and audit history.
- Accounts and contracts: allowlist before provider calls, exact account/environment/provenance, missing historical cash stays unknown, no historical rewrite; multiple underlying/contract candidates require selection rather than first-match behavior.
- Typed pricing preserves the existing Black–Scholes/CRR/IV/Greek unit and numerical baselines. Local conditional-paper monitoring preserves transaction rollback and old behavior; the execution engine itself remains a JS migration task.
- Search, feedback, image and sharing HTTP regressions cover scope filtering, current message revision, image signatures/model capability/files authorization, preview hashes, changed source versions, expiry, revocation and escaped public HTML.

## Browser observations

The isolated app was run through the real Hono server and built React bundle. A real Pi AgentSession used synthetic text deltas; no external model service was called.

1. A conversation completed with persisted cursor 8 and actual inventory 10 + 0 = 10. After server restart and explicit reauthorization, refresh and native JSONL download preserved the conversation. The provider call counter stayed at 1.
2. From the 13-template UI, a TEST breakout strategy was saved with explicit budget 10000 USD, lookback 2, 1000 notional, 0.1 allocation cap, and explicitly absent drawdown/stop/profit limits. These are test inputs, not user investment preferences.
3. A synthetic calendar/OHLC JSON snapshot dated 2026-01-06 was imported. Local monitoring reached WAITING_DATA, then human pause, resume, end and archive. The archived strategy version remained readable. A stale revision was rejected; refreshing the observation allowed the next explicit command.
4. Human-reviewed local sharing returned HTTP 200; revocation changed it to 404. This is an expiring local application snapshot, not a public deployment.
5. At a 390px mobile viewport, document width was 390px with no page horizontal overflow. Screenshot retained in the private knowledge-base evidence archive.

Browser review fixed the completed-chat sidebar status, reauthorization after a new browser identity, and rule-card presentation of explicitly disabled versus missing risk limits. The original Pi JSONL remains the native format. No approval token or test launch URL is included in public documentation.

## Limits and next work

All 114 requirements and 70 personal capabilities remain mandatory. Remaining JS/provider/compatibility migration, complete Wheel multi-account workflow, full rule-backtest/edit/archive navigation, all BOBBY interfaces, PDF/GIF, localization/PWA/voice, Arena and multi-broker integration are not complete. Real model routing quality, licensed market data and actual IBKR PAPER human-confirmation flows require separate configuration and validation. `check:complete` must remain nonzero while any requirement is unverified.
