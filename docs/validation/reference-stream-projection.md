# Reference decisions and ordered stream presentation

Date: 2026-12-07. Design v74 / S112. This records local controlled verification; browser acceptance and external model/market/IBKR PAPER integration were not performed in this phase.

## Change and failure mode

OpenMausBot's fixed `src/state/app-store.ts` separates event receipt from painting and uses an animation-frame/timer fallback. Our implementation independently uses a single pending paint with an already-reduced TurnView. Every event passes envelope, chat/turn and payload validation before advancing the accepted cursor. The previous React functional updater deferred payload validation while its external cursor advanced immediately; a bad payload could therefore be skipped after reconnect.

Text deltas are coalesced for presentation only. Snapshots, task results and terminal states flush immediately; stream completion/error flush accepted state. Invalid payload stops consumption; reconnect is GET and starts at the last accepted event. A new binding cannot display old state. Same-binding reconnect recovers accepted state even if disposal cancelled its last paint. Pending callbacks are invalidated on disposal. No approval, order mutation, broker capability or persistence format was added.

## Behavioral checks

- 1,000 ordered deltas create one pending paint; all 1,000 are reduced and duplicate replay does not duplicate text.
- Invalid payload and cross-turn event leave cursor unchanged; an ApiClient/SSE failure and GET resume consume the missing event without sending a command.
- Snapshot, result-unavailable, completed, failed and cancelled events publish earlier deltas immediately.
- Disposed callbacks/events cannot publish; accepted state survives a same-binding reconnect, while changed scope hides it.
- Synchronous injected scheduler remains usable. Paused animation frames use the timer fallback; cancel and late callbacks cannot publish twice. Timer throttling is not a hard real-time guarantee.

## Portable development entry

The prior public-source manifest omitted the local Git-excluded root AGENTS.md although G07 referenced it as verification evidence. Its current content was reviewed without changing instructions, and it is now included in the portable source candidate. The publication checker allows only this exact root guide, still scans its content, and continues refusing nested local guides and runtime credential files. It also refuses any declared implementation/verification evidence missing from the Git candidate. Two isolated-Git tests cover content rejection, nested guide rejection and missing evidence. Local Git exclusion is removed without staging or pushing user changes.

## Executed verification

- `node --test scripts/check-publication.test.mjs apps/web/test/turn-projection.test.js apps/web/test/stream.test.js apps/web/test/client.test.js`: 24 passed.
- Full `npm test`: 1170 passed, zero failures, after building the static client.
- `npm run check`: source checks, strict types, architecture, all-114 design audit, lint and formatting passed. Architecture covers 428 TypeScript files; direct legacy whole-service injections remain 0.
- `npm run build:web`: 230 modules built.
- Publication check ran against an isolated Git candidate containing all deliverable sources and the portable root guide; it did not stage or push the real repository.
- All 114 acceptance rows and 29 original-request trace rows are unchanged. End audit is valid; `check:complete` returns 1 because 38 requirements are VERIFIED and 76 are incomplete.

The first clean staging full suite had 1167/1168 passes: the CLI server test ran before static assets had been built. After building, all 9 CLI tests and the 1168-test suite passed; the final 1170 count includes the two subsequent publication tests. No test was removed or weakened. Build cache was kept in the temporary stage rather than writing through dependency symlinks.

## Remaining acceptance

E06/U03/G08 remain IN_PROGRESS; no requirement status was promoted. The separate S111 voice/PWA candidate remains uninstalled and awaiting browser acceptance. An existing microphone permission prompt is under user control; this phase did not take over the browser or use another browser to bypass it. No real microphone, model credential, user account, market subscription or broker order was used. Pi native capabilities and per-order Human in the loop remain.
