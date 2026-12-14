# Task runtime composition validation

2026-12-06 · design v19 · S056. Local synthetic tests only.


## Typed task runtime composition (2026-12-06, S056)

The legacy task-composition.js is now a 29-line host bridge, down from 315 lines. It projects only draft/read methods into TaskDraftAccess and attaches the shared model registry. The typed infrastructure task-runtime composes explicit adapters and audits the ten named tasks. It has no submission or approval capability. No architecture exception or whole-service injection budget was added.

Strategy version rules now live in application/task-strategies with a domain repository port. The infrastructure adapter owns record parsing and identity checks. Immutable version creation and optimistic head update share one transaction; a failed head write rolls back the new version. Current scopes, previous scopes, archive state and runtime invalidation are checked before writes. Corrupt head/version identities fail without rewriting historical data.

Separate adapters project the ledger, documents, provider envelopes, snapshots, calculations and order views. Ledger ownership still requires a current human binding; stale mappings remain UNKNOWN and malformed amounts are rejected. File identity/text type and provider/result metadata are validated with zod. Public order projections drop approval data before entering task use cases. Saved strategy records retain their existing database kinds and schema; no user data migration or cleanup is performed.

760 full local tests (including standalone package), 63 focused task/integrity tests, strict types, lint/format, 267-file architecture checks with zero whole-service injections, and the 175-module React build pass. Six new tests cover atomic rollback, scopes/invalidation, record identity, ledger decimal projection, file boundaries, provider/order output and forbidden execution getters. Browser testing uses the real Pi SDK with a synthetic model and separate home: one strategy/head/version is saved, budget 1000 USD, status saved and not running; no monitor or order is created. Refresh requires renewed private scope before the card is replayed, with the same version and still two model calls. No real model, market or broker integration is claimed.

The requirement matrix designVersion is corrected from stale v8 to the current v19; the previous hash already matched the prior design. All 114 acceptance texts, 29 trace rows, 70 BOBBY requirements and 122 compatibility operations remain. Status remains 26 VERIFIED / 59 IN_PROGRESS / 29 TODO; 88 requirements are incomplete. Pi native abilities and read/bash/edit/write remain separately configurable. READ_ONLY is the default, IBKR PAPER requires DU allowlisting and individual UI Human in the loop; LIVE remains unauthorized. Remaining JS includes host/session/config/broker execution and ledger code, alongside unfinished BOBBY journeys and external verification.
