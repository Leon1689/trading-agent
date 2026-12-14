# Native IPC dispatch validation

2026-12-06 · design v36 · S073. Local synthetic fixtures and the actual pinned CLI, no external accounts.


## Native IPC dispatch migration (2026-12-06, S073)

Parent-side native tool dispatch now lives in strict TypeScript with zod protocol contracts. The launcher shrinks from 331 to 291 lines and retains process creation, sandbox planning and cleanup; child extension and remaining launcher code still require migration. No extra child file or network grants are introduced. The dispatcher only receives registered tools, copied configuration, cancellation and a reply port, never the whole service, order submission or approval credentials.

Incoming ready/turn/cancel/tool messages use a discriminated union, exact envelope fields, finite bounded JSON, object arguments and the existing 4 MiB request ceiling. Invalid messages cannot execute a tool; correlated errors use only valid IDs. Tool names are unique and copied at registration; upstream serializable metadata is retained. Tool-specific schemas and scopes remain enforced by their existing adapters. Outgoing result envelopes are validated and failures expose bounded codes rather than diagnostic text.

Duplicate active IDs no longer replace cancellation ownership. Cancellation emits at most one cancellation result, retains the in-flight reservation until the underlying work settles and discards late success/failure. Shutdown aborts every invocation and suppresses later messages. Per-turn invocation budgets are preserved, and turn markers cannot clear the in-flight limit. A turn marker comes from the child and is a usage signal, not a security authorization or trusted accounting claim. Unknown names, including confirmation/submission requests, cannot expand the fixed registry. IPC disconnect races do not leak event-handler rejections.

865 full tests and 62 focused tests pass, including seven new protocol/lifecycle tests and actual official CLI extensions, sandboxing, tools, sessions, MCP and codemode regressions. The isolated compiled package performs an IPC handshake and tool invocation with TypeScript stripping disabled and only declared dependencies. Strict types/lint/format/architecture cover 323 TypeScript files with zero whole-service injections; Vite builds 194 modules.

The unchanged Web browser path still executes the actual SDK read/bash/edit/write tools and deterministic valuation using synthetic model responses: ten trading plus four native active tools, six synthetic responses, explicit history reauthorization without a new model call, and no overflow at 390px. This browser path does not exercise native CLI IPC; that behavior is tested directly and through the actual CLI. Real model/broker requests and orders are zero.

Status remains 31 VERIFIED / 60 IN_PROGRESS / 23 TODO (83 incomplete). All 114 original acceptance conditions, 29 source trace rows, 70 BOBBY capabilities, 122 compatibility operations and historical source text remain. READ_ONLY defaults, independent permissions, UI-only PAPER Human in the loop and unauthorized LIVE are unchanged. Remaining host JavaScript, complete BOBBY journeys and real external integration continue separately.
