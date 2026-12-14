# Native launch planning and process lifecycle

2026-12-06 · design v62 · S099. Local validation only.

The native launcher is now a 57-line path/configuration adapter, reduced from 291 lines. Four strict TypeScript modules own launch input contracts, resource/network/sandbox planning, process ownership and native tool orchestration. The agent runtime receives prepare/tools/configuration ports, without the entire TradingService or approval/submission capability.

The official CLI is unchanged. TUI/Print/JSON/RPC, automatic resource discovery, extensions, MCP, themes, templates, context files and explicit arguments remain configurable. The pinned official settings schema remains authoritative; stored future metadata is preserved and malformed setting roots are refused without replacement. Empty apiKeyEnv keeps its previous unconfigured meaning. The process.env host object is snapshotted before validation; only the selected model key and necessary fields reach the child. Reserved process-control variables cannot be supplied as the model key. Unused deployment fields are projected away from this launch boundary.

The permissions layer now declares node:dns/promises for the existing explicit target resolution, without widening application/domain imports. Broker gateway targets remain denied; only the granted proxy can be reached. Parent broker and confirmation credentials are not inherited. Ten trading tasks coexist with separately granted native tools.

Process error/close listeners are installed before callbacks. Callback failure kills the owned group and awaits close; normal exit preserves its code. Cleanup removes temporary signal listeners exactly once. Common inherit/pipe/ignore/overlapped stdio modes remain. Agent orchestration closes the proxy and aborts tools after preparation, tool construction, dispatcher or process failure.

1052 full tests, 35 focused native tests, types/lint/format, 392 scoped TS files with zero direct whole-service injections and a 217-module build pass. Six new tests cover callback failure, spawn error, normal exit, listener restoration, acquired-proxy cleanup, launch argument/environment validation and persisted setting metadata. Existing actual official CLI, JSON extension, RPC session/queue/compaction/retry, MCP/codemode, permitted network and callback-listener tests pass. The MCP fixture observes 17 actual tools: ten trading, four basic, a local extension, codemode and one MCP tool. No capability was removed to force a ten-tool total.

An independent official-SDK/Hono/React browser session completes four native tools and assess_position with fourteen tools and six synthetic calls. Inspected desktop/390px views retain the synthetic ledger N5601/P498/Q100. Storage holds one chat and one job, no order or approval. The browser validates the Web regression; actual native subprocess tests validate the native entry. No real external model, market or broker session is claimed.

All 114 acceptance requirements, 29 source mappings, 70 BOBBY items and 122 compatibility operations remain. No state is promoted: 36 VERIFIED, 60 IN_PROGRESS, 18 TODO; 78 incomplete. Remaining JS runtime/CLI/bridge adapters, personal feature journeys and external acceptance remain open. PAPER still requires individual human UI confirmation; LIVE remains unauthorized.
