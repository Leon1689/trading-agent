# Native child bridge lifecycle

2026-12-06 · design v66 · S103. Local synthetic validation.

The original 100-line child bridge is now a 30-line Node IPC adapter and a strict TypeScript extension lifecycle. Parent and child share validated IPC contracts. Descriptors retain serializable upstream metadata, image results and details; the native sandbox adds literal read access to six fixed support files, not an application-source directory grant.

Initialization has a 30-second deadline. Disconnect, synchronous send failure and asynchronous process.send callback failure settle pending invocations and release owned IPC/abort listeners. Synchronous disconnect during subscription is handled. Invalid envelopes and duplicate registered names close the bridge. Cancellation resolves the local call and forwards cancellation to the parent; late replies and colliding IDs cannot replace invocation ownership. Requests retain the 4 MiB bound; replies allow 8 MiB to carry the existing complete 4 MiB worker envelope plus metadata, with JSON depth/node limits retained.

Disconnected input remains blocked until final session shutdown. Registration failure also retains the guard. History scopes are validated and never downgraded: unknown private scopes remain required, malformed history blocks input, and all previous private grants must be restored. Model auth registers only the selected environment-variable reference; key values are not read or sent by the bridge.

The bridge does not replace active tools. The same read/bash/edit/write defaults and grep/find/ls/powershell definitions, ten task tools, extensions, MCP, codemode, commands, resources, retry, compaction and session controls remain. No approval or submission capability is added. Independent grants and human UI confirmation for each PAPER submission remain; LIVE is unauthorized.

1083 full tests, 39 focused tests, strict types/lint/format, 403 scoped TS files with zero direct whole-service injections and the 217-module build pass. Nine child tests cover lifecycle, messages and parent interaction. Actual native JSON/RPC/MCP/codemode exercise the bridge, with 17 tools in the explicit MCP fixture. App source and private data access remain denied. A compiled package without TS stripping or sibling sources executes a bridge request. The old registry fixture now models a connected JSON IPC channel and unsubscribe handles, including an asynchronous callback failure.

The independent SDK/Hono/React browser uses a synthetic provider for write/edit/read/bash and assess_position: 14 tools and six model-fixture calls. Desktop and 390px holdings preserve N5601/P498/Q100 with the unbound-account warning. No real model/broker, orders or approvals are involved. This browser regression covers the Web entry; the separate real CLI tests cover the child bridge.

All original 114 acceptance conditions, 29 trace entries, 70 BOBBY items and 122 compatibility operations remain. No acceptance state is promoted: 37 VERIFIED, 59 IN_PROGRESS, 18 TODO (77 incomplete). Remaining JS entry/configuration adapters, personal features and external integrations still need work.
