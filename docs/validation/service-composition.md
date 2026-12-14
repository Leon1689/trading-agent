# Business service composition validation

2026-12-06 · design v54 · S091. Local isolated evidence.

Business wiring now has three typed composition modules: research/account services, workspace/monitoring services, and conversations/durable jobs. Inputs derive from existing narrow ports; outputs are explicit. None takes TradingService, a global container, or a broker submit/approval port. Shared read-provider operation names are a closed union, and use cases receive individual callbacks.

TradingService is reduced from 466 to 362 lines. Native method receiver binding, per-turn scopes/guards/chat identity, dynamic account allowlists, read limits and cancellation signals remain. The ten trading tasks and separate human confirmation stay unchanged. Remaining host, task factory and compatibility glue still need migration; this does not complete E01.

If assembly fails after a newly created business store returns, the constructor closes that store. Startup plus cleanup failure retains both errors and the original cause. Caller-supplied stores stay caller-owned until successful construction. No records/schema are rewritten, and allocations inside TradingStore before it returns are outside this checkpoint's ownership claim.

Six new behavior regressions cover persisted records across failed startup, dual errors, supplied-store ownership, dynamic account allowlists/signal identity, bounded research with partial source failure, and original runner binding/ten-tool conversation scope. The first research fixture omitted required dates; its input was corrected without weakening validation. 1007 full and 67 focused tests, strict types/lint/format, 367 scoped TS files/zero direct whole-service injections and the 210-module build pass.

An isolated official SDK/Hono/React flow with old dispatch disabled executed write/edit/read/bash plus assess_position. Desktop and 390px screenshots were inspected; reload with explicit grants read the saved result. Six synthetic provider calls, one completed job, no orders and no actual model/market/broker requests. 34/114 conditions are VERIFIED; 80 remain incomplete. All original acceptance conditions and historical BOBBY material remain.
