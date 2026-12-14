# Standalone application composition

2026-12-06 · design v64 · S101. Local synthetic validation.

The standalone runtime entry is now a 16-line adapter, down from 74 lines. Three strict TS modules own framework/path contracts, infrastructure home preparation and API-root resource composition. The adapter supplies official configuration/SDK factories and the source location. Only the named composition file gains infrastructure imports; ordinary routes and domain permissions remain unchanged.

Home inputs are checked before directory creation. Both source and home are resolved to real paths before choosing the computer workspace. This fixes the alias mismatch found by the first test run on macOS /var versus /private/var: source-contained data must select a workspace beside the source, while similarly prefixed siblings are independent. Existing config, SQLite filenames, sessions, 0700 home mode and framework metadata remain intact.

Configuration/schema validation and computer policy precede acquired runtime resources. Supplied runner/providers/clock retain identity; no substitute model is created. The existing owner still closes service, runner and ledger in order, coalesces close calls, handles first-projection failure and reports cleanup errors. This is startup composition, not a task-visible service locator.

1065 full tests, 32 startup/config/migration/API tests, strict types, lint/format, 399 scoped TS files with zero direct whole-service injections and a 217-module build pass. Four new cases cover invalid paths before factories, canonical aliases/prefix boundaries, injected identities/closure, and real config/ledger/file reopening. An actual CLI tools command retains ten trading plus four native tools. Existing migration and cleanup regressions pass.

An independent SDK/Hono/React browser run exercises write/edit/read/bash and assess_position with fourteen tools and six synthetic model calls. Desktop/390px holdings retain N5601/P498/Q100, with no claimed broker association and no order/approval writes. No real model or broker is used. All original acceptance text remains: 37 VERIFIED, 59 IN_PROGRESS, 18 TODO (77 incomplete); no state changes this phase. Remaining CLI/legacy-server/native-bridge adapters and personal/external journeys remain open.
