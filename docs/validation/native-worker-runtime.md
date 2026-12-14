# Native worker runtime validation

2026-12-06 · design v31 · S068. Actual SDK and local sandbox; synthetic model responses.


## Native computer worker in TypeScript (2026-12-06, S068)

The original 88-line JavaScript worker becomes a three-line entry. Agent-runtime validates a one-request envelope and invokes the original eight SDK tools; permissions owns byte input, workspace checks and the fixed bash subprocess. Runtime and contract modules compile into the isolated package. The entry has no trading service, business database, approval or credential-store access. Remaining session/native hosts and other legacy paths still require migration.

The worker now accumulates at most 4 MiB of bytes before fatal UTF-8 decoding, fixing corruption when Chinese or emoji cross stdin chunk boundaries. Strict zod validates the envelope, finite bounded JSON, tool name and call ID. The selected official parameter schema is compiled into zod and paired with its own SDK execution type; arguments are neither coerced nor stripped. Malformed/oversized/invalid UTF-8 requests return one bounded error. Output keeps the original structured results and is checked before serialization. The canonical workspace and target paths are rechecked, rejecting traversal, symlinks, hardlinks and special files. Bash retains fixed flags and the sanitized worker environment; abort listeners are removed, pre-abort has no process effects, and the parent retains process-group deadlines and output limits.

The host supplies exactly five static support-file paths. The kernel sandbox grants literal reads for those files, with no directory-wide source read, network or additional write access. All sixteen policy configurations and eight tool definitions are unchanged; thirty-two profile comparisons differ only by those five literal reads. These paths are host-owned, not model arguments or user-configurable permission grants.

831 full tests and 65 focused tests pass, including six new Unicode/protocol/path/cancellation/profile regressions. The isolated-package test now executes compiled write/read/bash with TypeScript stripping disabled and only declared dependencies available. Strict checks cover 310 TypeScript files with zero whole-service injections; Vite builds 189 modules. Browser verification with the actual SDK and sandbox plus synthetic model transport completes write/edit/read/bash and deterministic assessment: 10+4 tools, six responses, refresh with explicit history reauthorization without rerunning, and a 390px layout that fits. No real model/market/broker requests or orders occur.

The matrix remains 29 VERIFIED / 61 IN_PROGRESS / 24 TODO (85 incomplete), with all original 114 acceptance conditions, 29 trace rows, 70 BOBBY capabilities, 122 operations and historical source text retained. The preceding session-migration note was mistakenly attached to F02 (opportunity cards); this document-only evidence association is corrected to F36 (multi-turn context), without changing either acceptance condition or completion status. Default READ_ONLY, UI-only PAPER Human in the loop, and unauthorized LIVE remain unchanged.
