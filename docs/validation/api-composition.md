# Typed API composition validation

2026-12-06 · design v50 · S087. Independent local offline SDK instance.

The 390-line JavaScript HTTP binding implementation moved into a strict TypeScript composition root. Its 39-line compatibility entry selects explicit host capabilities. Seven named binders own conversation, research, order, account, inbox, library/monitoring and bootstrap ports. Types derive from existing adapters/application interfaces; no new architecture exception, `any`, broad cast or `allowJs` was added. The root assembles capabilities and is not exposed as a service locator.

All prior HTTP capability groups remain. Draft/read order services and human review/confirmation have separate inputs; the ten model tasks gain neither approval nor broker submission. The existing transport trace correlation is now declared in the order context type; this does not add durable order tracing or satisfy the full observability requirement. The existing host and generic HTTP serialization boundary still include explicitly unknown values, so this is not whole-repository type completeness.

Ledger projection now validates its input with the existing task ledger view contract before scalar conversion, retaining exact decimal strings and unknown positions. Missing optional library/strategy controls produce `CAPABILITY_UNAVAILABLE` (503) at access, while bootstrap and the task inventory remain available. Source failures preserve saved account evidence; cancellation is rethrown rather than presented as a successful unavailable response.

Commands and observed results:

- `node --test apps/api/test/*.test.js`: 59 passing tests, including six new behavior regressions.
- `npm test`: 974 passing tests, including package compilation and isolated installation regressions.
- Type, architecture, lint and formatting checks: passed; 356 TS source files, zero direct whole-service injections.
- `npm run build:web`: passed, 210 transformed modules.
- After evidence refresh, `check:design` must pass; `check:complete` remains exit 1 because 80 requirements are incomplete.

The six new cases cover source failure with preserved snapshots; abort propagation; absent optional capabilities without breaking startup; rejection before object-to-string ledger coercion; exact decimals/unknown positions; and draft trace forwarding without entering human approval ports. Existing API tests cover authentication, CSRF, deadlines, order review/confirmation, task input, sharing, memory, monitors, alerts, notifications and chat streams. No acceptance condition was weakened.

Browser verification used the original SDK with offline synthetic responses and a fresh local database. The running label appeared before the stream ended; stopping the first turn produced USER_CANCELLED and no tools. An explicit later question executed official write/edit/read/bash plus assess_position, with fourteen visible tools and an independently specified Black–Scholes value of 10.450584. Desktop and 390px screenshots were inspected. Refresh and explicit reauthorization read saved results without another provider invocation (seven total). Records contain one chat and two jobs, CANCELLED/COMPLETED, with no orders. Authentication URLs and fixture credentials are excluded from publication artifacts.

This is not a real model/provider/broker integration test. READ_ONLY remains the default. Separately configured IBKR PAPER is limited to allowed DU accounts and per-action human UI approval; LIVE remains unauthorized. Pi native capabilities, JSONL, independent grants, the ten trading tasks, 122 compatibility operations and all seventy BOBBY requirements remain intact. The matrix retains 34 VERIFIED / 60 IN_PROGRESS / 20 TODO.
