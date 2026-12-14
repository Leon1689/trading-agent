# CLI arguments and host lifecycle

2026-12-06 · design v65 · S102. Local synthetic validation.

The 155-line CLI is now a 40-line terminal/path/official-entry adapter. Three strict TS modules own discriminated command input, filesystem initialization, and command/service lifecycle composition. Only the named API composition file gains infrastructure/domain imports; ordinary routes remain restricted.

All commands remain: serve, serve-legacy, init, doctor, tools, run, native and migrate. Home precedence, chat/source selectors and existing no-open behavior are preserved. --paper means LOCAL_PAPER only; native arguments after -- pass through unchanged. Defaults and explicit empty scope lists retain their meaning. Invalid commands/options/port/scope and missing prompt/source fail before runtime creation. Errors omit supplied parameter values.

Native inventory reuses COMPUTER_TOOL_GRANTS. Tools and conversation output receive narrow runtime validation. Text confirmation is only a prompt; there is no approval/submission CLI command. Native exit codes, selected chat/scopes and runtime finally-close behavior remain. Initialization uses exclusive wx/0600 and does not overwrite. Explicit legacy migration retains its original host.

A started server is closed if output or signal registration fails, retaining both startup and cleanup errors. SIGINT/SIGTERM coalesce into one close, remove owned listeners, and consume synchronous/asynchronous close failure into exit code 1. Closing is not business rollback. Real CLI Hono auth/listening/SIGTERM and the official native --version were executed.

1074 full tests, 36 CLI/startup/native/migration tests, strict types, lint/format, 402 scoped TS files with zero direct whole-service injections and a 217-module build pass. Nine new cases cover parsing, early rejection, exclusive init, doctor/tools/native inventory, existing chat and output validation, native exit, shutdown errors, actual serving and old-server/migration wiring.

The browser opens an actual CLI serve process with model disabled. Explicit synthetic Black-Scholes inputs produce 10.450584 and Greeks; desktop/390px holdings retain N5601/P498/Q100 and unbound-account warnings. No model or broker is called, and no order/approval is written. SDK capabilities are covered by the independent native/full regressions, not claimed from this deterministic browser run.

All original acceptance text and 114/29/70/122 inventories remain. There is no state promotion: 37 VERIFIED, 59 IN_PROGRESS, 18 TODO (77 incomplete). Remaining legacy server/native bridge/config adapters and complete personal/external journeys remain open. PAPER still requires individual human UI confirmation; LIVE is unauthorized.
