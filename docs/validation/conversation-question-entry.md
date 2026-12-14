# Conversation question entry validation

2026-12-06 · design v12 · S049. Local synthetic data/model only; no external calls, account access or orders.

- 737 full tests, strict types, 225-file architecture/zero whole-service injections, lint, format and 170-module React build pass.
- Seven question starters use the default conversation composer. Browser selection preserves the original budget10000/risk-unconfirmed/research-only draft; zero model calls, zero new chats and unchanged three scopes before explicit Send. Edited text arrives unchanged at the real Pi session's synthetic model boundary. No account or financial defaults are invented. Overlength rejects without replacing the draft.
- Tests preserve explicit user conditions and exact quoted account IDs; non-account questions contain no account binding. Account questions without a selected account ask for one instead of inventing it.
- Manual research returns an explicit synthetic123.45USD. Removing market scope clears manual cards and conversation price from DOM; restoring scope replays only authorized durable conversation results. Old manual results remain absent, model calls remain2. Context change unmounts the research subtree; it does not cancel or undo previously authorized server operations.
- Final-build browser also verifies keyboard Enter selects a question and focuses the composer; the draft-only status disappears after Send.
- Desktop and390px browser screenshots inspected. A first viewport resize screenshot was taken before layout settled; the final capture waits for390px and two animation frames, with document width390. This is recorded as a corrected capture, not a product layout claim based on the first image.
- Pi native capabilities,10 trading tasks and interface-only Human in the loop remain in the complete regression suite. READ_ONLY is unchanged, LIVE remains unauthorized.

F01 and F03 cover default conversational entry, contextual research/position/strategy starters and editable screening/hotspot/comparison questions. They do not claim full F04/F09/F36/F47 natural-language or external-provider acceptance. Remaining matrix:25 VERIFIED/56 IN_PROGRESS/33 TODO,89 unfinished. Complete gate remains1.
