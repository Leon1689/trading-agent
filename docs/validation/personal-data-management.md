# Selected personal fields: export and clear validation

S148 · 2026-12-09 · design v109. Local SQLite/Hono/React, independent synthetic homes. No real user data, credentials, brokers or models were accessed.

## Behavior and boundaries

Settings adds a selection-based workflow for profile display name/bio, display language/timezone and research-memory entries. These are the exact editable categories, not an application-wide data deletion facility. Existing profile editing, session logout and per-workspace exports remain available. Nothing is selected by default. Research memory requires independent portfolio permission.

A server-stored preview freezes category, count, revision, source-record fingerprint, action and digest for five minutes. Export/clear rechecks every record and consumes the preview inside the same SQLite transaction. Changed bytes even without a revision increment, stale/expired/replayed previews, different actions and revoked grants reject. Export selects known fields only, excluding unknown metadata. Clear resets known profile/display fields or empties memory while retaining unknown metadata and monotonic versions. Old memory selections are invalidated. Audits contain identifiers/category/version/count only; content is not copied into audit events. Failures roll back both records and preview consumption.

Ledger, orders, approvals, snapshots, risk configuration, immutable audit, chats/native sessions, files, reports, strategies, connections, secrets, exports and backups are retained. This is logical field clearing, not secure erasure, revocation of already-sent model context, broker disconnection or a complete backup. Preview metadata is retained for auditability. Other F45 data types and connection lifecycle remain incomplete.

## Executed checks

- Eight vertical tests: SQLite permission checks, selected export, protected record preservation, stale byte/revision/expiry/action/scope/replay rejection, private audit exclusion, atomic rollback after audit failure, abort, real Hono cookie/Origin/CSRF/strict body and forbidden categories, unchanged ledger/no orders, and SSR with no selection/private requests.
- Final project suite: 1537 passed, zero failures/skips. Final type, architecture, lint/format, design and build results recorded in the S148 archive. Strict completion remains exit1 with52 incomplete requirements.
- Browser: actual JSON download contains exactly selected synthetic profile/memory data. Two tabs sharing one login: update profile in tab2, then tab1 clear rejects PERSONAL_DATA_PREVIEW_STALE. Fresh preview of all3 categories succeeds and refreshes profile/display UI. Ledger byte-equivalent state and no orders verified after shutdown. Desktop/390px screenshots inspected; document width390, modal client/scroll width352.
- Initial failures: Node strip-only runtime rejected parameter properties, SSR fixture needed the existing Vite loader, and architecture guard rejected both directions of a type dependency between pure domain and contracts. Corrected without widening architecture policy. The first cross-tab attempt re-authenticated and therefore correctly failed CSRF; it is not the stale-data acceptance evidence. Final browser uses one shared login.

F45 moves TODO→IN_PROGRESS only. 62 verified,46 in progress,3 implemented,3TODO. No other state or original acceptance changed. No actual repository stage, commit or push.
