# Native session management validation

2026-12-06 · design v41 · S078. Real local SDK, isolated data and synthetic model responses.


## Native session management (2026-12-06, S078)

The primary host delegates native describe/export/fork behavior to a TypeScript session store, reducing pi-session-runtime.js from 568 to 522 lines. The store receives only the native file permission adapter and a read-only busy-session view. Official SessionManager continues to own session identity, ancestry and branching; file limits, path checks and exclusive publication remain in the existing permission adapter. There is no database, model, approval or broker execution port in the store.

Describe returns null for a never-run chat instead of creating history. Export retains the original JSONL bytes, including line endings and unknown SDK fields. Fork selects the existing native user entry, preferring its stable entry ID over its index, and branches immediately before that turn. Active source/target sessions, invalid entries and occupied targets are refused; private-scope entries and ancestry remain intact. The source history is unchanged, and creating a branch does not send its replacement draft or run a model.

The UI now renders actual native session ID, entry count and current-branch user count, instead of an absent persistence flag. A null response has an explicit empty state. Conversation management is keyed by chat, account and scopes so old metadata and delayed responses cannot enter a new view. The key is namespaced separately from the research workspace; browser testing caught and corrected an initially colliding key. The rename form is also keyed by chat identity/title, fixing a pre-existing stale default input after selection changes. An unsent editor draft remains an in-memory draft; refresh is not claimed to persist it.

906 full tests and 64 focused tests pass, including five new real-SDK session-store tests and one rendering test. Strict checks cover 334 TypeScript files, zero whole-service injections and a 202-module Vite build. Actual local SDK/Hono/React browser validation uses six synthetic model responses to execute read/bash/edit/write and assess_position (14 registered tools). The downloaded 63,575-byte JSONL matches the original SHA-256 before and after branching. The branch reports five entries and zero user turns. Switching to a never-run chat clears old metadata, returns the empty state and creates no native file. Desktop and 390px layouts are inspected. The isolated database contains three chats, one completed job and one exported file; two native files remain. No real model/broker calls or orders occur.

All 114 acceptance conditions, 29 trace rows, 70 BOBBY capabilities and 122 compatibility operations remain. Status stays 32 VERIFIED / 61 IN_PROGRESS / 21 TODO, 82 incomplete. Pi capabilities and independent permissions remain, READ_ONLY is the default, PAPER writes require per-action human UI confirmation and LIVE is unauthorized. Remaining host/session orchestration, legacy runtime, full personal-feature journeys and external integrations are not declared complete.
