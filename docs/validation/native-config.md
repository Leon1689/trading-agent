# Native configuration and resource validation

2026-12-06 · design v22 · S059. Local synthetic verification only.


## Native configuration and resources (2026-12-06, S059)

Native configuration is now split between strict TypeScript/zod contracts, an application path policy, a filesystem adapter and an SDK adapter. The previous 250-line pi-native-config.js is a 21-line bridge that reads the pinned official settings schema and supplies its TypeBox validator. No reduced settings whitelist replaces upstream validation. Default configuration, both published examples and a synthetic all-tools configuration have identical normalized values and capability reports before and after migration.

Resources, prompts, tools, directories, Pi environment flags and independent permissions have typed boundaries. Unknown local keys, non-JSON values, relative paths, malformed network destinations and incorrect booleans are rejected without echoing values. Returned nested settings are owned copies. File-backed settings require explicit workspace and agent directories; overrides do not rewrite settings files. All twenty existing capability descriptions and the eight configurable official builtins remain; compaction, retry, thinking, cache warming and template options keep their effective values.

The official resource loader still discovers permitted AGENTS, skills and prompt templates. Executable extensions/packages/MCP retain the isolated native entry and are not evaluated inside the broker host. Read authority is independent of write and process grants. SYSTEM and APPEND_SYSTEM sources now receive the same canonical-path check, including symlink changes and reloads; denied sources cannot be returned after a failed reload. Granting the corresponding read directory allows legitimate external text resources.

The current-turn and historical-result panels show safe public failure codes with actionable resource-permission guidance. A denied resource turn clearly states that no model call occurred; granting permission does not automatically resend a question. Model, account and order diagnostics are not copied into these messages.

774 full local tests, 49 focused native/configuration tests, strict types, 275-file architecture checks with zero whole-service injections, lint/format and the 179-module React build pass. Tests exercise actual Pi resource loading, automatic compaction, retry, native print/RPC, all four basic tools plus trading tasks, explicit file settings, path grants and symlink failures. Browser verification uses a real Pi session, local text fixtures and a synthetic model: ungranted resources stop before a model call; an explicit resource grant allows template expansion, discovered context and actual deterministic pricing (two model calls). With separate read/write/Shell grants, all four native tools become visible (10+4=14), and the SDK advertises skill descriptions as its upstream rules require (one further model call). No real model, market or broker connection was used.

26 VERIFIED / 59 IN_PROGRESS / 29 TODO remain; 88 requirements still need complete acceptance. Native runtime/session orchestration, execution transport and ledger host JS, full BOBBY journeys and external acceptance remain unfinished. The 114 original acceptance texts, 29 trace rows, 70 BOBBY entries and 122 compatibility operations are unchanged. READ_ONLY is the default; IBKR PAPER requires per-action UI Human in the loop; LIVE remains unauthorized. See validation/native-config.md.
