# Conversation task result validation

2026-12-06, design v10, S047. Local fixtures only; no real model, market or brokerage calls and no orders.

- Full suite: 729 tests passed, zero failures/skips. Targeted stream/result suite: 24 passed. Strict types, lint, 219-file architecture/zero whole-service injections and 167-module React build passed.
- Actual task execution through the chat worker produces a saved TaskResult; SQLite reopen and cursor replay return identical values without a second tool or model call. Different browser sessions and revoked scopes cannot read it.
- SQLite-trigger failure on result insertion rolls back completion metadata and result together; the turn fails explicitly. Native tools, mismatched task names, submitted=true, cyclic/nonfinite data, credential fields and oversized results do not become research cards.
- Browser uses the real Pi SDK session and a synthetic two-step model stream: tool selection then explanation. The actual assess_position calculation returns price 10.450583572185565 and Delta 0.6368306511756191. Cards show 10.450584/0.636831; exported JSON retains the full values and submitted=false.
- Browser refresh/reselect restores the card. Model calls remain 2. Content hiding removes values from rendered text; revoking compute immediately removes the card and price; restoring scope rereads the saved result without a new call. At 390px document width remains 390px.
- Both old execute and CompatibilityBoundary.execute are poisoned during browser verification. The primary route/session/task path works independently. Pi native and sandbox regression tests remain in the full suite.

Limits: structured cards show the latest turn; earlier stored events are not yet exposed in a complete history browser. Results above 2 MiB show an unavailable notice rather than entering SSE. Real model extraction/provider/IBKR PAPER acceptance and remaining BOBBY journeys are not proven by these fixtures. The 114-item completion gate remains unsatisfied. Interface Human in the loop and independent scopes remain unchanged.
