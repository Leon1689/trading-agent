# Task factory and model tool contracts

2026-12-06 · design v56 · S093. Local isolated evidence.

Shared `task-tool.ts` contracts now describe invocation context, options, tool definitions, text results with validated TaskResult/error details, inventory and registry bindings. Existing zod input/result checks and the unique ten-task descriptors remain authoritative; shared types do not replace runtime validation. The previous TaskToolOptions import path remains available.

`task-host-composition.ts` selects only draft/read methods and contract lookups. Its order port excludes human approval, submission and raw transport. PAPER DU/config checks, signals, run guards, binding, time/output budgets remain unchanged. The typed host calls this factory directly with two registry functions. The legacy task-composition entry shrinks from 29 to seven lines, preserving imports. Host and runner tool arrays are now TaskToolDefinition[] rather than unknown[]. Native tools keep their separate contracts/counts. No reverse layer import or new architecture exception was added. Order/simulation wrappers and configuration I/O still need migration.

Existing behavior coverage passes: 1011 full tests, 71 task/guard/budget/contract/strategy/host tests, strict types/lint/format, 370 scoped TS files/zero direct whole-service injections and 210 Vite modules. No duplicate tests were added for this behavior-preserving move. Existing negative tests ensure task assembly does not even read human approval/submit getters, and standalone compiled-package imports still work.

An isolated official SDK/Hono/React browser flow with old dispatch disabled succeeded with write/edit/read/bash and assess_position. Desktop/390px screenshots were inspected. Six synthetic provider calls, one completed job, no orders; explicit grants after reload read saved results without additional calls. No real external model/data/broker interaction. 34/114 conditions remain VERIFIED; 80 incomplete. All original conditions, 70 BOBBY entries and 122 compatibility operations remain, with native permissions and human-only PAPER approval unchanged.
