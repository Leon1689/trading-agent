# Compatibility model runner migration

2026-12-06 · design v71 · S108.

The old 487-line pi-runtime.js is now a 19-line catalog/environment adapter. Three strict TypeScript modules own complete SDK turn input, selected tool execution and AgentCore compatibility orchestration. The main application continues to use the official AgentSession/SessionManager. Shared model streams, validated protocol projection and awaited event relay are reused. The architecture allowlist explicitly names the existing pi-agent-core/pi-ai dependencies; no layer exception or whole-service budget is added.

Complete SDK transcripts are copied and checked before provider work; oversized history is rejected without truncation. Corrupted messages previously accepted by shallow validation are now rejected. Legacy UI-history import and original JSONL bytes are untouched. Tool implementations and prepareArguments are captured, JSON parameter schemas are bounded copies, and additional metadata is retained. Attempts and actual executions keep their existing distinct counts. Malformed tool content becomes a safe failed result. Cancelled/closed turns cannot publish late progress or success. A terminal model event settles without waiting for an unfinished upstream result. An invalid error transcript is marked transcriptUnavailable rather than falsely returned as an empty complete history.

Compatibility settings retain their previous no-retry/no-compaction policy; the primary AgentSession still has configurable native retry, compaction, resources and all native capabilities. PiRunError identity, old createPiRunner import and the enumerable read-only supportsImages attribute remain.

1141 full tests and 71 focused tests pass, along with strict types, lint, formatting, 421 scoped TS files/zero whole-service injections and the 228-module build. Six new regressions exercise valid/invalid history, captured tools and argument preparation, invalid result content, terminal events with unending upstream results, late cancellation outcomes and retained exports. Actual SDK/native and isolated compiled-package regressions also pass.

An initial new fixture used a parameter named authorization. Existing generic credential redaction redacts that name even inside schema properties. The copy test now uses an ordinary units field; this change does not resolve schema-aware redaction, which remains explicitly recorded against E03. Diagnostic redaction is not weakened to make that test pass.

The isolated browser runs the main SDK/Hono/React path using only synthetic model responses. Official write/edit/read/bash and assess_position succeed, 14 tools are disclosed, and six fixture requests produce the deterministic price 10.450584. Desktop/390px and explicit reauthorization after refresh pass without replay. There are no real model/broker connections, orders or approvals. Compatibility AgentCore behavior is validated separately by tests; it is not described as the browser's primary runner.

Design v71 preserves all 114 acceptances, 29 trace entries, 70 BOBBY items and 122 mappings. No status is promoted: 38 VERIFIED, 61 IN_PROGRESS, 15 TODO (76 incomplete). Remaining legacy entries, personal features, schema-aware redaction and real integrations remain. File/Shell/network/broker permissions are independent. PAPER submissions still require individual human UI approval; LIVE is unauthorized.
