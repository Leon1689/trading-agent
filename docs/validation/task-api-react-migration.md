# Task/API/React migration validation

Date: 2026-12-06 (Asia/Shanghai). Scope: local code checkpoint based on design v4; not a claim that all 114 requirements or all 70 BOBBY personal features are complete.

## Automated evidence

- `npm test`: **600 tests passed, zero failed/skipped/cancelled** in the integrated checkpoint. This includes ledger, existing trading/permission/native regression, new domain/application/adapter tests, actual Hono composition, Hono human-approval contracts, React client/component behavior, architecture and evidence checker tests, and isolated package loading.
- `npm run check:types`: strict TypeScript and noUncheckedIndexedAccess passed.
- `npm run check:architecture`: 93 TS source files checked; zero remaining direct whole-service injections and zero exemption budget. Static scope is explicit; legacy JavaScript is not claimed to be fully layered.
- `npm run check:lint` and `npm run check:format`: ESLint and Prettier checks passed for their configured scopes. All production and test JS/TS were formatted; formatting is not behavioral verification.
- `npm run build:web`: production React/Vite build succeeded.
- Native integration executes actual Pi AgentSession and original CLI JSON/RPC with controlled model streams. MCP/codemode and the official file tools remain usable with independent grants.
- `task-registry.test.js` enumerates standalone, extension, IPC and compatibility registration names and schemas. `pi-session-runtime.test.js` verifies the actual SDK and provider transcript sees 10 tasks by default, or 14 tools with the four explicit computer grants.
- CLI inventory reports 10 trading / 0 native / 0 external by default; task schemas total 32,672 UTF-8 bytes at this checkpoint. External extensions can add tools; native totals must be inspected rather than assumed.

The suite caught and fixed a real browser fetch receiver error, monitor adapter signature mismatches, private-history library visibility, explicit decimal provider-history conversion, and preservation of blocked-task reasons. An architecture test fixture was updated to set its historical budget explicitly; the production budget remains zero.

## Browser verification

Using the actual Hono host with an isolated temporary data home and no model/broker credentials:

- Authentication opened the new React default conversation page and the three primary navigation entries.
- An explicit BS call (S=100, K=100, T=1, r=0.05, q=0, sigma=0.2) rendered price **10.450584**, Delta **0.636831**, Gamma **0.018762**, Theta/day **-0.017573**, Vega/IV percentage point **0.37524**.
- Created and renamed a real persisted conversation; the list and detail showed the new title.
- Imported a CSV with e1:+200, e2:-50, e3:-10 and duplicate e1; the file inspector showed **3 unique events, 1 duplicate, 140.00 USD**, and explicitly no ledger update.
- Downloaded the imported CSV through the browser; bytes exactly matched the uploaded source. At a 390px mobile viewport, document width stayed 390px and the three navigation controls remained accessible.
- The unconfigured holdings page showed `UNCONFIGURED`, empty accounts and no invented holdings.
- The inbox showed its empty state and explicit read-only monitoring controls.

Human-confirmation replay/expiry/version/session/CSRF/late-cancel protections were tested with synthetic gateway responses. No actual broker confirmation was clicked, no real order was submitted, and no real model or market subscription was verified.

## Honest completion boundary

New primary Hono/model paths bypass the old string dispatcher, but the full 122-operation compatibility migration is incomplete. Runtime/composition/provider/quant/local simulation JS remains. Event outbox and resumable SSE, full strategy templates/rule backtests, complete 70-feature UI reachability, internationalization/voice/PWA and multi-broker live integration remain open. Requirement records therefore remain partial where the whole acceptance criterion is not met. `check:design` passing means evidence integrity, not implementation completion; `check:complete` must still fail while requirements remain.
