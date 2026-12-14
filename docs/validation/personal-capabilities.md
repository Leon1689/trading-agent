# Personal capability validation

2026-12-06 · design v24 · S061. Local verification without external connections.


## Personal capabilities and limits (2026-12-06, S061)

Settings now contains a lazily opened personal capability report. It is available without a configured model or subscription. The report shows the current process's model/tool budgets, response tokens, message budget, request deadline, parallel monitor quota and polling interval, upload limits, reminder setting, source configuration and execution mode. Values come from explicit configuration projections, not duplicated UI defaults. Configured connections are never labelled verified. Model and market subscriptions remain with their providers; the app has no paywall or billing system.

The read-only flow is React PersonalCapabilities → authenticated GET /api/capabilities/personal → a narrow configuration projection → a strict TypeScript report service. Zod validates the complete input and output; query fields and invalid output are rejected. The service has no store, provider, model or execution port. It never probes a connection or reads billing, credentials, environment references, account IDs, endpoint URLs or filesystem paths. The composition root explicitly selects permitted booleans and limits. No settings, permissions or tasks change when opening or refreshing the report.

The personal-equivalent BOBBY Pro comparison remains visible: configurable parallel monitors, cross-strategy allocation/rebalancing, explicit preference memory and cross-strategy risk/frequency enforcement. It accurately marks the latter unfinished workflows and real-model preference quality. Parallel monitoring is not permission to submit orders. The app continues to expose ten trading tasks, with native tools counted separately; IBKR PAPER still requires a human UI action for every external trading change and LIVE remains unauthorized.

786 full tests, six focused capability/composition tests, strict type/lint/format checks, 286-file architecture checks with zero whole-service injections and a 183-module Vite build pass. HTTP tests verify no-model access, authentication, strict query/output rejection, custom configuration values, no side effects and absence of account/credential/endpoint information. Browser testing uses a local runtime with no configured model or broker: opening Settings makes zero capability requests until expanded; the report shows custom 3/7 call budgets, quota 12 and upload limits 999999/44444/55555 bytes. Refresh, synthetic request failure/recovery, Escape dismissal and a 390px viewport (352px dialog without overflow) pass. No real external connection or order was made.

F44 is VERIFIED under its existing personal-edition acceptance (no paid platform is required). This does not mark F67–F70 or external integrations complete. The matrix is 27 VERIFIED / 60 IN_PROGRESS / 27 TODO, with 87 requirements still incomplete. All original 114 acceptance texts, 29 trace rows, 70 BOBBY capabilities and 122 compatibility operations remain. Remaining work includes host JS migration, attachments, language/voice, Arena, portfolio journeys and external acceptance.
