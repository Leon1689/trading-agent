# Native model stream validation

2026-12-06 · design v39 · S076. Real local SDK with injected offline streams; no external model.


## Native model stream control (2026-12-06, S076)

The primary Pi session host delegates model streaming to a typed runtime module. It owns one turn's immutable model-call, message-count, token and deadline limits, uses narrow transport/context-projection/redaction/failure/settings ports, and has no session-manager, database or broker-execution dependency. The SDK's current compaction and provider-retry settings remain in use. Incoming per-request options cannot override configured credentials, ambient environment isolation, attribution, token limits or timeout. Source context is retained rather than silently truncated; a limit becomes an explicit error.

Each output stream settles only once. Cancellation removes the abort listener immediately, including while transport acquisition never resolves, and late provider events/results cannot replace the terminal result. An SDK done event finalizes directly without awaiting a broken later result promise. Already cancelled calls consume no provider budget. Provider diagnostics are reduced to bounded retry hints; they do not latch a turn failure that would disable the SDK's configured retry. Thinking/text deltas and final usage preserve their order. Request projection and credential redaction remain explicit callbacks from the host; this phase does not claim the whole remaining JS host has migrated.

The host falls from 686 to 605 JS lines. The layer policy explicitly permits the pre-existing official @earendil-works/pi-ai/utils/event-stream dependency in agent-runtime, while retaining zero whole-service injection budget and every other direction/import check. This is not a generic external-import exemption or a new OS/network grant. The existing strict zod runner configuration remains the external configuration boundary; the new module uses SDK-derived event/context/message types without broad casts or any.

Browser cancellation exposed a display bug: generic CANCELLED labels called a stopped research turn a cancelled order. A typed TurnStatus component now labels current and historical research jobs independently (已停止研究/研究完成), while broker cancellation retains 已撤单. State records, order transitions and authorization are unchanged.

891 full tests and 68 focused tests pass, including nine new model-stream tests and a task/order-label regression. Strict checks cover 331 TypeScript files, zero whole-service injections and a 202-module Vite build. Actual local Pi SDK/Hono/React runs execute write, edit, read, bash and assess_position through six synthetic responses, show ten task tools plus four native tools, and preserve history after refresh without another provider call. A seventh deliberately pending fixture transport is cancelled through the UI; no tool or broker operation is retried. Final status and 390px layout are inspected. Real external model/broker calls are zero. The isolated business database has one chat and two jobs, no orders.

Status remains 32 VERIFIED / 61 IN_PROGRESS / 21 TODO, 82 incomplete. All 114 original acceptance conditions, 29 trace rows, 70 BOBBY capabilities, 122 compatibility operations and historical text remain. Native Pi abilities, independent permissions, READ_ONLY defaults and UI-only PAPER confirmation are retained; LIVE is unauthorized. Remaining session orchestration, tool bridging, legacy runtime/host and external integration still require work.
