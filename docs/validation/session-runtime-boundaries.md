# Session runtime boundary validation

2026-12-06 · design v30 · S067. Actual SDK and local sandbox; synthetic model responses.


## Session runtime boundaries in TypeScript (2026-12-06, S067)

The primary SDK session host now uses shared typed configuration, redaction, cancellation, in-memory credentials and native-history readers. It shrinks from 893 to 749 lines; the compatibility runner shrinks from 581 to 487 lines. These are partial migrations: the remaining JavaScript session and worker hosts still require migration. Official AgentSession, ModelRuntime, SessionManager JSONL, branching, recovery, resources, compaction and retry remain in place.

Both runner configurations are validated with strict zod contracts. Native defaults and the compatibility runner's explicit limits retain their prior meanings; unknown configuration fields now fail instead of being ignored. Complete native settings still pass through the separate official-schema adapter. Redaction preserves valid values, bounds recursion and rejects cycles. Error codes stay public and bounded; cancellation preserves typed deadlines and removes listeners. History readers validate private-scope metadata before returning it, preserve unknown future scope names as requirements, and do not rewrite stored entries or IDs.

An existing credential-store race is fixed: refresh callbacks and deletion serialize per provider as required by the SDK. Independent providers can proceed concurrently. Values are cloned on read and write, validated against API-key/OAuth forms, and list reports the actual credential type. Failed, invalid and cancelled mutations cannot commit late values; cancellation rejects the caller promptly while retaining the queue until the callback settles. This is an app-owned in-memory store, with no global credential-file access. Actual OAuth login and provider refresh are not claimed as tested.

825 full tests and 68 focused tests pass, including nine new concurrency, cancellation, redaction, configuration and actual SDK history regressions. Seven valid configurations, three redaction samples and real session metadata/tree match the previous implementation; original history remains unchanged. Strict checks cover 308 TypeScript files with zero whole-service injections. The isolated compiled package imports successfully and the frontend builds 189 modules.

Browser verification runs the actual SDK and sandbox with synthetic model responses: write/edit/read/bash and assess_position succeed, 10 trading tasks plus four native tools are visible, and six model responses remain six after refresh and explicit history reauthorization. The 390px viewport fits. No real model/market/broker requests or orders occur. The matrix remains 29 VERIFIED / 61 IN_PROGRESS / 24 TODO (85 incomplete). All 114 acceptance conditions, 29 trace rows, 70 BOBBY capabilities, 122 compatibility operations and historical source text are retained. Default READ_ONLY, UI-only PAPER Human in the loop and unauthorized LIVE remain unchanged.
