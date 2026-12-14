# Computer permission policy validation

2026-12-06 · design v28 · S065. Actual local sandbox/SDK; model responses are synthetic.


## Typed computer permission policy (2026-12-06, S065)

Computer configuration, workspace validation, sandbox profile generation and capability reporting now live in strict TypeScript contracts and the permissions layer. The 295-line computer-tools.js host now has 203 lines: SDK factory registration and isolated process execution remain there pending their own migration. The host supplies the default tool directory and resolved SDK/worker/runtime paths; the policy layer does not import the SDK, application services or broker ports. The permissions source tree is now explicitly included in the root TypeScript project as well as the existing package compiler and architecture checks.

Invalid flags, unknown fields, invalid paths and timeouts fail before creating a workspace. Canonical source/data overlap checks, traversal, symlink, hard-link and special-file protection remain. Sandbox temporary writes must be inside the workspace and use a directory. File read, file write and shell grants remain independent; shell write may be denied while the write tool is permitted. Sandbox profiles still deny all network traffic and application credentials, and there is no unsandboxed fallback. No existing config or user data was rewritten.

810 full tests and 59 focused native/policy tests pass, including real macOS execution of official read/write/edit/bash and optional grep/find/ls, private-file and loopback rejection, timeout and cancellation. An independent before/after comparison verifies 16 valid permission configurations, 32 generated profiles and the names/descriptions/parameters of all eight native tools. New tests cover validation before filesystem effects, alias isolation, dangling links and external temporary paths. Strict type/lint/format and 301-file architecture checks pass with zero whole-service injections; Vite builds 189 modules and the isolated package loads without TypeScript sources.

Browser acceptance uses a real Pi SDK session and synthetic model responses. After independent file/Shell grants the session exposes 10 trading tasks plus 4 native tools, actually writes/edits/reads a workspace file, invokes bash and computes a deterministic option price. Refresh does not re-run the model. The first QA transport attempt failed because the fixture read tool inventory from the wrong SDK object; the fixture was corrected to use the session API and the interrupted turn was preserved. No real model, market or broker request or order was made. The 390px viewport is checked separately.

The matrix remains 29 VERIFIED / 61 IN_PROGRESS / 24 TODO (85 incomplete). The original 114 acceptance requirements, 29 trace rows, 70 BOBBY capabilities and 122 compatibility operations remain. Pi capabilities and independent grants are preserved, default broker mode is READ_ONLY, PAPER actions still require UI Human in the loop, and LIVE remains unauthorized. Remaining tool execution/session/host JavaScript, complete BOBBY journeys and real external acceptance continue.
